using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

/// <summary>종료 코드. 자동 테스트가 실패 원인을 구분하는 데 사용한다.</summary>
enum ExitCode
{
    Success = 0,
    Unexpected = 1,
    InvalidArguments = 2,
    DataPathRejected = 3,
    PortUnavailable = 4,
    FileMissing = 5,
    ServerStopped = 6,
    VersionMismatch = 7,
    StillClosing = 8
}

/// <summary>사용자에게 보여 줄 문구와 종료 코드를 가진 오류</summary>
sealed class LauncherException : Exception
{
    public readonly ExitCode Code;

    public LauncherException(ExitCode code, string message) : base(message)
    {
        Code = code;
    }
}

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        // 인수가 잘못되었어도 자동 테스트가 메시지 상자에서 멈추지 않게 한다.
        bool quiet = Array.IndexOf(args, "--no-browser") >= 0;
        try
        {
            Options options = Options.Parse(args);
            using (SingleInstance instance = new SingleInstance(options.DataKey))
            {
                if (!instance.AcquireOrNotify()) return (int)ExitCode.Success;

                LauncherException error;
                try
                {
                    using (TrayApp app = new TrayApp(options, instance))
                    {
                        Application.Run(app);
                        error = app.Error;
                    }
                }
                finally
                {
                    // 오류 상자를 띄워 둔 동안에도 다시 실행할 수 있게 먼저 놓는다.
                    instance.Release();
                }
                if (error != null) throw error;
            }
            return (int)ExitCode.Success;
        }
        catch (Exception exception)
        {
            LauncherException known = exception as LauncherException;
            ShowError(known != null ? known.Message : "예상하지 못한 오류가 발생했습니다.\n\n" + exception.Message, quiet);
            return (int)(known != null ? known.Code : ExitCode.Unexpected);
        }
    }

    static void ShowError(string message, bool quiet)
    {
        if (!quiet)
        {
            MessageBox.Show(message, "Ops Desk", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        byte[] bytes = new UTF8Encoding(false).GetBytes(message + "\n");
        using (Stream stderr = Console.OpenStandardError()) stderr.Write(bytes, 0, bytes.Length);
    }
}

sealed class Options
{
    public const int DefaultPort = 47831;

    public string DataDir;
    /// <summary>같은 데이터 폴더인지 비교하는 실제 경로</summary>
    public string DataKey;
    public int Port = DefaultPort;
    public bool NoBrowser;

    public static Options Parse(string[] args)
    {
        Options options = new Options();
        string dataDir = null, port = null;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--no-browser" && !options.NoBrowser) options.NoBrowser = true;
            else if (args[i] == "--data-dir" && dataDir == null && i + 1 < args.Length) dataDir = args[++i];
            else if (args[i] == "--port" && port == null && i + 1 < args.Length) port = args[++i];
            else throw Invalid("알 수 없거나 잘못된 인수입니다: " + args[i]);
        }

        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (local.Length == 0) throw new LauncherException(ExitCode.DataPathRejected, "Windows의 로컬 데이터 폴더를 찾을 수 없습니다.");
        string workDir = Path.Combine(local, "OpsDesk");
        string workKey = RealPath.Resolve(workDir);

        if (args.Length == 0)
        {
            options.DataDir = workDir;
            options.DataKey = workKey;
            return options;
        }

        if (dataDir == null || port == null) throw Invalid("--data-dir과 --port를 함께 지정해야 합니다.");
        if (!Regex.IsMatch(port, "^[0-9]{4,5}$") || int.Parse(port) < 1024 || int.Parse(port) > 65535)
            throw Invalid("--port는 1024~65535의 정수여야 합니다.");
        if (dataDir.StartsWith("\\\\") || dataDir.StartsWith("//"))
            throw new LauncherException(ExitCode.DataPathRejected, "--data-dir에 네트워크 경로를 지정할 수 없습니다.");
        if (!Regex.IsMatch(dataDir, @"^[A-Za-z]:[\\/]")) throw Invalid("--data-dir은 드라이브를 포함한 절대 경로여야 합니다.");

        options.Port = int.Parse(port);
        options.DataKey = RealPath.Resolve(dataDir);
        options.DataDir = Path.GetFullPath(dataDir);
        // 네트워크 드라이브는 같은 폴더인지 확실히 알 수 없다.
        if (options.DataKey.StartsWith(@"\\?\UNC\"))
            throw new LauncherException(ExitCode.DataPathRejected, "--data-dir에 네트워크 경로를 지정할 수 없습니다.");
        if (options.DataKey == workKey || options.DataKey.StartsWith(workKey + "\\"))
            throw new LauncherException(ExitCode.DataPathRejected, "--data-dir에 실제 업무 데이터 폴더를 지정할 수 없습니다.");
        return options;
    }

    static LauncherException Invalid(string message)
    {
        return new LauncherException(ExitCode.InvalidArguments, message);
    }
}

/// <summary>폴더 링크, 짧은 이름, subst 드라이브를 풀어낸 경로를 구한다.</summary>
static class RealPath
{
    const uint BackupSemantics = 0x02000000;

    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string name, uint access, FileShare share, IntPtr security, FileMode mode, uint flags, IntPtr template);

    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint length, uint flags);

    public static string Resolve(string path)
    {
        try
        {
            string existing = Path.GetFullPath(path);
            string rest = "";
            // 아직 없는 폴더는 존재하는 가장 가까운 상위 폴더를 기준으로 한다.
            while (!Directory.Exists(existing))
            {
                string parent = Path.GetDirectoryName(existing);
                if (parent == null) throw new IOException("드라이브를 찾을 수 없습니다.");
                string name = Path.GetFileName(existing);
                if (name.Length > 0) rest = "\\" + name + rest;
                existing = parent;
            }
            using (SafeFileHandle handle = CreateFile(existing, 0, FileShare.ReadWrite | FileShare.Delete, IntPtr.Zero, FileMode.Open, BackupSemantics, IntPtr.Zero))
            {
                if (handle.IsInvalid) throw new IOException("폴더를 열 수 없습니다. (" + Marshal.GetLastWin32Error() + ")");
                StringBuilder buffer = new StringBuilder(32768);
                uint length = GetFinalPathNameByHandle(handle, buffer, (uint)buffer.Capacity, 0);
                if (length == 0 || length >= buffer.Capacity) throw new IOException("실제 경로를 구할 수 없습니다. (" + Marshal.GetLastWin32Error() + ")");
                return (buffer.ToString().TrimEnd('\\') + rest).ToUpperInvariant();
            }
        }
        catch (Exception exception)
        {
            throw new LauncherException(ExitCode.DataPathRejected, "데이터 폴더를 확인할 수 없습니다: " + path + "\n\n" + exception.Message);
        }
    }
}

/// <summary>같은 데이터 폴더를 한 번만 열게 하고, 다시 실행하면 기존 런처에 알린다.</summary>
sealed class SingleInstance : IDisposable
{
    readonly EventWaitHandle show;
    readonly EventWaitHandle closing;
    readonly Mutex mutex;

    public SingleInstance(string dataKey)
    {
        string hash;
        using (SHA256 sha = SHA256.Create())
            hash = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(dataKey))).Replace("-", "");
        string name = "Local\\OpsDesk-" + hash;
        // 이벤트를 뮤텍스보다 먼저 준비해야 동시에 실행해도 알릴 대상이 없는 순간이 없다.
        show = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-show");
        closing = new EventWaitHandle(false, EventResetMode.ManualReset, name + "-closing");
        mutex = new Mutex(false, name);
    }

    public WaitHandle ShowRequested { get { return show; } }

    /// <summary>새로 시작해도 되면 true, 기존 런처에 화면 열기를 요청했으면 false</summary>
    public bool AcquireOrNotify()
    {
        for (int attempt = 0; attempt < 75; attempt++)
        {
            if (TryAcquire())
            {
                closing.Reset();
                show.Reset();
                return true;
            }
            if (!closing.WaitOne(0))
            {
                BrowserWindow.AllowOthersToActivate();
                show.Set();
                return false;
            }
            Thread.Sleep(200);
        }
        throw new LauncherException(ExitCode.StillClosing, "이전에 실행한 Ops Desk가 아직 종료되지 않았습니다. 잠시 후 다시 실행하세요.");
    }

    bool TryAcquire()
    {
        try { return mutex.WaitOne(0); }
        catch (AbandonedMutexException) { return true; }
    }

    public void BeginClosing()
    {
        closing.Set();
    }

    public void Release()
    {
        mutex.ReleaseMutex();
    }

    public void Dispose()
    {
        mutex.Dispose();
        closing.Dispose();
        show.Dispose();
    }
}
