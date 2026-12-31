using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

enum Health
{
    NotReady,
    Ready,
    VersionMismatch
}

/// <summary>런처가 실행한 Node.js 서버 하나</summary>
sealed class ServerProcess
{
    readonly Process process;
    readonly ServerLog log;
    readonly Thread[] readers;
    readonly int port;
    readonly string instance;
    readonly object errorLock = new object();
    readonly Queue<string> lastErrors = new Queue<string>();
    string firstError;

    public static ServerProcess Start(string dataDir, int port)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string node = Path.Combine(root, @"runtime\node.exe");
        string entry = Path.Combine(root, @".output\server\index.mjs");
        foreach (string file in new[] { node, entry })
        {
            if (!File.Exists(file))
                throw new LauncherException(ExitCode.FileMissing, "필요한 파일이 없습니다. ZIP 파일의 압축을 모두 풀었는지 확인하세요.\n\n" + file);
        }
        CheckPort(port);
        return new ServerProcess(root, node, entry, dataDir, port);
    }

    static void CheckPort(int port)
    {
        TcpListener listener = new TcpListener(IPAddress.Loopback, port);
        listener.ExclusiveAddressUse = true;
        try
        {
            listener.Start();
        }
        catch (SocketException exception)
        {
            string cause = exception.SocketErrorCode == SocketError.AddressAlreadyInUse
                ? "다른 프로그램이 사용하고 있습니다."
                : exception.Message;
            throw new LauncherException(ExitCode.PortUnavailable, "포트 " + port + "을(를) 사용할 수 없습니다.\n\n" + cause);
        }
        finally
        {
            listener.Stop();
        }
    }

    ServerProcess(string root, string node, string entry, string dataDir, int port)
    {
        this.port = port;
        instance = Guid.NewGuid().ToString("N");

        ProcessStartInfo info = new ProcessStartInfo(node, "\"" + entry + "\"");
        info.WorkingDirectory = root;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardInput = info.RedirectStandardOutput = info.RedirectStandardError = true;
        info.StandardOutputEncoding = info.StandardErrorEncoding = Encoding.UTF8;

        List<string> inherited = new List<string>();
        foreach (string name in info.EnvironmentVariables.Keys)
        {
            string upper = name.ToUpperInvariant();
            if (upper == "HOST" || upper == "PORT" || upper.StartsWith("NODE_") || upper.StartsWith("NITRO_")
                || upper.StartsWith("NUXT_") || upper.StartsWith("OPSDESK_")) inherited.Add(name);
        }
        foreach (string name in inherited) info.EnvironmentVariables.Remove(name);
        info.EnvironmentVariables["OPSDESK_DATA_DIR"] = dataDir;
        info.EnvironmentVariables["NITRO_HOST"] = "127.0.0.1";
        info.EnvironmentVariables["NITRO_PORT"] = port.ToString();
        info.EnvironmentVariables["OPSDESK_EXIT_ON_STDIN_END"] = "1";
        info.EnvironmentVariables["OPSDESK_INSTANCE_ID"] = instance;

        // 자식은 생성되는 순간부터 같은 Job에 들어가므로 런처가 강제 종료되어도 서버가 남지 않는다.
        LauncherJob.JoinSelf();
        process = Process.Start(info);
        try
        {
            LauncherJob.ExcludeNewChildren();
        }
        catch
        {
            Kill();
            throw;
        }

        log = new ServerLog(dataDir);
        readers = new[]
        {
            Background(delegate { Read(process.StandardOutput, false); }),
            Background(delegate { Read(process.StandardError, true); })
        };
    }

    static Thread Background(ThreadStart action)
    {
        Thread thread = new Thread(action);
        thread.IsBackground = true;
        thread.Start();
        return thread;
    }

    void Read(StreamReader reader, bool isError)
    {
        string line;
        while ((line = reader.ReadLine()) != null)
        {
            log.Write(line);
            if (!isError) continue;
            lock (errorLock)
            {
                if (firstError == null && line.Contains("Error:")) firstError = line.Trim();
                lastErrors.Enqueue(line);
                if (lastErrors.Count > 5) lastErrors.Dequeue();
            }
        }
    }

    public bool HasExited { get { return process.HasExited; } }

    public void WaitForExit()
    {
        process.WaitForExit();
        foreach (Thread reader in readers) reader.Join(1000);
    }

    /// <summary>stdin을 닫아 정상 종료를 요청하고, 제한 시간이 지나면 강제 종료한다.</summary>
    public void Stop(int timeout)
    {
        try { process.StandardInput.Close(); }
        catch (IOException) { }
        if (!process.WaitForExit(timeout)) Kill();
        WaitForExit();
        log.Close();
    }

    void Kill()
    {
        try { process.Kill(); }
        catch (InvalidOperationException) { }
        catch (Win32Exception) { }
    }

    /// <summary>서버가 스스로 끝났을 때 보여 줄 원인</summary>
    public string DescribeFailure()
    {
        lock (errorLock)
        {
            string cause = firstError ?? string.Join("\n", lastErrors.ToArray());
            return (cause.Trim().Length > 0 ? cause : "원인이 출력되지 않았습니다.") + "\n\n로그: " + log.FilePath;
        }
    }

    public Health CheckHealth()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
            request.Proxy = null;
            request.KeepAlive = false;
            request.AllowAutoRedirect = false;
            request.Timeout = request.ReadWriteTimeout = 2000;
            string body;
            using (WebResponse response = request.GetResponse())
            using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                body = reader.ReadToEnd();

            Dictionary<string, object> values = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(body);
            // 다른 프로그램이 같은 포트에서 응답하면 instance가 다르다.
            if (values == null || !Matches(values, "app", "ops-desk") || !Matches(values, "instance", instance)) return Health.NotReady;
            return Matches(values, "version", TrayApp.Version) ? Health.Ready : Health.VersionMismatch;
        }
        catch (WebException) { return Health.NotReady; }
        catch (IOException) { return Health.NotReady; }
        catch (ArgumentException) { return Health.NotReady; }
        catch (InvalidOperationException) { return Health.NotReady; }
    }

    static bool Matches(Dictionary<string, object> values, string key, string expected)
    {
        object value;
        return values.TryGetValue(key, out value) && expected.Equals(value);
    }
}

/// <summary>서버 출력을 기록한다. 기록에 실패해도 출력을 읽는 일은 계속할 수 있게 예외를 던지지 않는다.</summary>
sealed class ServerLog
{
    const long MaxBytes = 5 * 1024 * 1024;

    public readonly string FilePath;
    readonly string previousPath;
    readonly object writeLock = new object();
    StreamWriter writer;

    public ServerLog(string dataDir)
    {
        string folder = Path.Combine(dataDir, "logs");
        FilePath = Path.Combine(folder, "server.log");
        previousPath = Path.Combine(folder, "server.previous.log");
        Try(delegate
        {
            Directory.CreateDirectory(folder);
            Rotate();
        });
    }

    public void Write(string line)
    {
        lock (writeLock)
        {
            if (writer == null) return;
            Try(delegate
            {
                writer.WriteLine(line);
                if (writer.BaseStream.Length > MaxBytes) Rotate();
            });
        }
    }

    public void Close()
    {
        lock (writeLock) CloseWriter();
    }

    void Rotate()
    {
        CloseWriter();
        if (File.Exists(FilePath))
        {
            File.Delete(previousPath);
            File.Move(FilePath, previousPath);
        }
        writer = new StreamWriter(new FileStream(FilePath, FileMode.CreateNew, FileAccess.Write, FileShare.Read), new UTF8Encoding(false));
        writer.AutoFlush = true;
    }

    void Try(Action action)
    {
        try { action(); }
        catch (IOException) { CloseWriter(); }
        catch (UnauthorizedAccessException) { CloseWriter(); }
    }

    void CloseWriter()
    {
        StreamWriter closing = writer;
        writer = null;
        if (closing == null) return;
        try { closing.Dispose(); }
        catch (IOException) { }
    }
}

/// <summary>런처와 서버를 묶는 Job Object. 핸들은 직접 닫지 않으며 런처 프로세스가 끝날 때 닫힌다.</summary>
static class LauncherJob
{
    const int ExtendedLimitInformation = 9;
    const uint KillOnJobClose = 0x2000;
    const uint SilentBreakawayOk = 0x1000;

    static IntPtr job;

    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits
    {
        public BasicLimits Basic;
        public ulong ReadOperations, WriteOperations, OtherOperations, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr security, string name);

    [DllImport("kernel32", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int type, ref ExtendedLimits limits, int length);

    [DllImport("kernel32", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32")]
    static extern IntPtr GetCurrentProcess();

    public static void JoinSelf()
    {
        job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Win32Exception();
        SetLimits(KillOnJobClose);
        if (!AssignProcessToJobObject(job, GetCurrentProcess())) throw new Win32Exception();
    }

    /// <summary>이후에 실행하는 브라우저와 탐색기가 런처와 함께 끝나지 않게 한다.</summary>
    public static void ExcludeNewChildren()
    {
        SetLimits(KillOnJobClose | SilentBreakawayOk);
    }

    static void SetLimits(uint flags)
    {
        ExtendedLimits limits = new ExtendedLimits();
        limits.Basic.LimitFlags = flags;
        if (!SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(limits))) throw new Win32Exception();
    }
}
