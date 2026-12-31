using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

/// <summary>트레이 아이콘과 서버의 시작부터 종료까지를 관리한다. 상태는 화면 스레드에서만 바꾼다.</summary>
sealed class TrayApp : ApplicationContext
{
    const int StopTimeout = 10000;
    const int SessionEndTimeout = 3000;
    const uint EarlyShutdownLevel = 0x300; // 일반 프로그램의 기본값은 0x280이고, 높을수록 먼저 신호를 받는다.

    [DllImport("kernel32")]
    static extern bool SetProcessShutdownParameters(uint level, uint flags);

    public static readonly string Version = ((AssemblyInformationalVersionAttribute)Attribute.GetCustomAttribute(
        Assembly.GetExecutingAssembly(), typeof(AssemblyInformationalVersionAttribute))).InformationalVersion;

    readonly Options options;
    readonly SingleInstance instance;
    readonly SynchronizationContext ui;
    readonly ContextMenuStrip menu;
    readonly NotifyIcon icon;
    readonly ManualResetEvent stopped = new ManualResetEvent(false);
    readonly ManualResetEvent stopListening = new ManualResetEvent(false);
    Thread showListener;
    ServerProcess server;
    BrowserWindow window;
    bool findingWindow;
    bool ready;
    volatile bool closing;

    /// <summary>오류로 끝났을 때의 원인. 정상으로 끝나면 null이다.</summary>
    public LauncherException Error { get; private set; }

    public TrayApp(Options options, SingleInstance instance)
    {
        this.options = options;
        this.instance = instance;
        ui = new WindowsFormsSynchronizationContext();
        SynchronizationContext.SetSynchronizationContext(ui);

        menu = new ContextMenuStrip();
        menu.Items.Add("열기", null, delegate { OpenScreen(); });
        menu.Items.Add("데이터 폴더 열기", null, delegate { OpenDataFolder(); });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("종료", null, delegate { Close(null, StopTimeout); });

        icon = new NotifyIcon();
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("OpsDesk.ico"))
            icon.Icon = new Icon(stream, SystemInformation.SmallIconSize);
        icon.Text = "Ops Desk - 시작 중";
        icon.ContextMenuStrip = menu;
        icon.MouseClick += delegate(object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) OpenScreen(); };
        icon.Visible = true;

        SystemEvents.SessionEnding += OnSessionEnding;
        ui.Post(delegate { Start(); }, null);
    }

    // 화면 스레드에서 실행하므로 서버를 Job에 묶는 일이 끝날 때까지 클릭과 메뉴가 처리되지 않는다.
    void Start()
    {
        if (closing) return;
        try
        {
            server = ServerProcess.Start(options.DataDir, options.Port);
        }
        catch (LauncherException exception)
        {
            Close(exception, 0);
            return;
        }
        catch (Exception exception)
        {
            Close(new LauncherException(ExitCode.Unexpected, "서버를 실행할 수 없습니다.\n\n" + exception.Message), 0);
            return;
        }

        // Windows가 끝날 때 서버보다 먼저 신호를 받아야 서버를 정상 종료할 수 있다. 서버가 같은 값을 물려받지 않게 실행한 뒤에 바꾼다.
        SetProcessShutdownParameters(EarlyShutdownLevel, 0);
        RunInBackground(WaitUntilReady);
        RunInBackground(delegate
        {
            server.WaitForExit();
            ui.Post(delegate { OnServerExited(); }, null);
        });
        showListener = RunInBackground(delegate
        {
            WaitHandle[] handles = { stopListening, instance.ShowRequested };
            while (WaitHandle.WaitAny(handles) == 1) ui.Post(delegate { OpenScreen(); }, null);
        });
        if (options.NoBrowser)
        {
            RunInBackground(delegate
            {
                using (Stream stdin = Console.OpenStandardInput())
                    while (stdin.ReadByte() >= 0) { }
                ui.Post(delegate { Close(null, StopTimeout); }, null);
            });
        }
    }

    static Thread RunInBackground(ThreadStart action)
    {
        Thread thread = new Thread(action);
        thread.IsBackground = true;
        thread.Start();
        return thread;
    }

    // DB 사본과 구조 변경이 오래 걸릴 수 있으므로 전체 시간에는 제한을 두지 않는다.
    void WaitUntilReady()
    {
        while (!closing && !server.HasExited)
        {
            Health health = server.CheckHealth();
            if (health != Health.NotReady)
            {
                ui.Post(delegate { OnResponded(health); }, null);
                return;
            }
            Thread.Sleep(200);
        }
    }

    void OnResponded(Health health)
    {
        if (closing) return;
        if (health == Health.VersionMismatch)
        {
            Close(new LauncherException(ExitCode.VersionMismatch,
                "프로그램 폴더에 다른 버전의 파일이 섞여 있습니다. 폴더를 지우고 ZIP 파일의 압축을 새로 푸세요."), StopTimeout);
            return;
        }
        ready = true;
        icon.Text = "Ops Desk";
        OpenScreen();
    }

    void OnServerExited()
    {
        if (closing) return;
        string summary = ready ? "Ops Desk 서버가 예기치 않게 끝났습니다." : "Ops Desk를 시작할 수 없습니다.";
        Close(new LauncherException(ExitCode.ServerStopped, summary + "\n\n" + server.DescribeFailure()), 0);
    }

    // 준비되기 전의 요청은 무시한다. 준비되면 어차피 화면을 연다.
    void OpenScreen()
    {
        if (closing || !ready || options.NoBrowser || findingWindow) return;
        if (window != null && window.TryActivate()) return;
        window = null;

        HashSet<IntPtr> existing = BrowserWindow.FindAll();
        string url = "http://127.0.0.1:" + options.Port + "/";
        foreach (string name in new[] { "msedge.exe", "chrome.exe" })
        {
            string browser = FindApp(name);
            if (browser == null || !TryLaunch(browser, "--app=" + url)) continue;
            findingWindow = true;
            RunInBackground(delegate
            {
                BrowserWindow found = BrowserWindow.WaitForNew(existing, options.Port);
                ui.Post(delegate { window = found; findingWindow = false; }, null);
            });
            return;
        }
        if (!TryLaunch(url, "")) ShowWarning("브라우저를 열 수 없습니다. 브라우저에서 다음 주소를 직접 여세요.\n\n" + url);
    }

    void OpenDataFolder()
    {
        if (closing) return;
        if (!TryLaunch(options.DataDir, "")) ShowWarning("데이터 폴더를 열 수 없습니다.\n\n" + options.DataDir);
    }

    static string FindApp(string name)
    {
        foreach (RegistryKey hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            using (RegistryKey key = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + name))
            {
                string path = key == null ? null : key.GetValue(null) as string;
                if (path != null && File.Exists(path.Trim('"'))) return path.Trim('"');
            }
        }
        return null;
    }

    static bool TryLaunch(string target, string arguments)
    {
        ProcessStartInfo info = new ProcessStartInfo(target, arguments);
        info.UseShellExecute = true;
        // 남아 있는 브라우저가 프로그램 폴더를 붙잡아 업데이트를 막지 않게 한다.
        info.WorkingDirectory = Environment.SystemDirectory;
        try
        {
            using (Process.Start(info)) return true;
        }
        catch (Win32Exception) { return false; }
        catch (FileNotFoundException) { return false; }
    }

    static void ShowWarning(string message)
    {
        MessageBox.Show(message, "Ops Desk", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    // 이 함수가 끝나면 Windows가 런처를 끝낼 수 있으므로 서버가 끝날 때까지 기다린다.
    void OnSessionEnding(object sender, SessionEndingEventArgs e)
    {
        Close(null, SessionEndTimeout);
        stopped.WaitOne(SessionEndTimeout);
    }

    void Close(LauncherException error, int timeout)
    {
        if (closing) return;
        closing = true;
        Error = error;
        instance.BeginClosing();
        stopListening.Set();
        icon.Text = "Ops Desk - 종료 중";
        RunInBackground(delegate
        {
            if (server != null) server.Stop(timeout);
            stopped.Set();
            // 다음에 실행한 런처의 화면 열기 요청을 가로채지 않도록 수신이 끝난 뒤에 이벤트를 닫게 한다.
            if (showListener != null) showListener.Join();
            ui.Post(delegate { ExitThread(); }, null);
        });
    }

    // Application.Run도 끝날 때 호출하므로 두 번 실행되어도 문제없어야 한다.
    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            SystemEvents.SessionEnding -= OnSessionEnding;
            icon.Dispose();
            menu.Dispose();
        }
        base.Dispose(disposing);
    }
}
