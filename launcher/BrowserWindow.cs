using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

/// <summary>런처가 연 브라우저 창 하나. 다시 열 때 새 창을 만들지 않고 앞으로 가져오는 데 사용한다.</summary>
sealed class BrowserWindow
{
    const string ClassName = "Chrome_WidgetWin_1"; // Edge와 Chrome이 함께 쓰는 창 클래스
    const int Restore = 9;
    const int AnyProcess = -1;
    const string Mark = "OpsDeskLauncher";

    delegate bool EnumCallback(IntPtr window, IntPtr parameter);

    [DllImport("user32")]
    static extern bool EnumWindows(EnumCallback callback, IntPtr parameter);

    [DllImport("user32")]
    static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32")]
    static extern bool IsIconic(IntPtr window);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr window, StringBuilder text, int length);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr window, StringBuilder text, int length);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    static extern bool SetProp(IntPtr window, string name, IntPtr value);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    static extern IntPtr GetProp(IntPtr window, string name);

    [DllImport("user32")]
    static extern bool ShowWindowAsync(IntPtr window, int command);

    [DllImport("user32")]
    static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32")]
    static extern bool AllowSetForegroundWindow(int processId);

    readonly IntPtr handle;
    readonly IntPtr mark;

    BrowserWindow(IntPtr handle, IntPtr mark)
    {
        this.handle = handle;
        this.mark = mark;
    }

    /// <summary>지금 열려 있는 브라우저 창. 브라우저를 실행하기 전에 구해 새 창과 구분한다.</summary>
    public static HashSet<IntPtr> FindAll()
    {
        HashSet<IntPtr> windows = new HashSet<IntPtr>();
        EnumWindows(delegate(IntPtr window, IntPtr parameter)
        {
            if (IsWindowVisible(window) && Read(GetClassName, window) == ClassName) windows.Add(window);
            return true;
        }, IntPtr.Zero);
        return windows;
    }

    /// <summary>새로 열린 창을 최대 10초 동안 찾는다. 없으면 null을 돌려준다.</summary>
    public static BrowserWindow WaitForNew(HashSet<IntPtr> existing, int port)
    {
        // app/utils/window-title.ts와 같아야 한다. 포트로 다른 런처의 창과 구분한다.
        string title = port == Options.DefaultPort ? "Ops Desk" : "Ops Desk (" + port + ")";
        for (int attempt = 0; attempt < 50; attempt++)
        {
            foreach (IntPtr window in FindAll())
            {
                if (existing.Contains(window) || Read(GetWindowText, window) != title) continue;
                IntPtr mark = new IntPtr(port);
                return SetProp(window, Mark, mark) ? new BrowserWindow(window, mark) : null;
            }
            Thread.Sleep(200);
        }
        return null;
    }

    /// <summary>창을 앞으로 가져온다. 이미 닫혔으면 false를 돌려준다.</summary>
    public bool TryActivate()
    {
        // 닫힌 창의 핸들이 다른 창에 다시 쓰였으면 표식이 없다.
        if (GetProp(handle, Mark) != mark || !IsWindowVisible(handle)) return false;
        if (IsIconic(handle)) ShowWindowAsync(handle, Restore);
        SetForegroundWindow(handle);
        return true;
    }

    /// <summary>이미 실행 중인 런처가 창을 앞으로 가져올 수 있게 허용한다.</summary>
    public static void AllowOthersToActivate()
    {
        AllowSetForegroundWindow(AnyProcess);
    }

    static string Read(Func<IntPtr, StringBuilder, int, int> read, IntPtr window)
    {
        StringBuilder text = new StringBuilder(256);
        read(window, text, text.Capacity);
        return text.ToString();
    }
}
