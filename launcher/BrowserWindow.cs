using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

/// <summary>런처가 연 브라우저 창 하나. 다시 열 때 새 창을 만들지 않고 앞으로 가져오는 데 사용한다.</summary>
sealed class BrowserWindow
{
    const string Title = "Ops Desk";
    const string ClassName = "Chrome_WidgetWin_1"; // Edge와 Chrome이 함께 쓰는 창 클래스
    const int Restore = 9;
    const int AnyProcess = -1;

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

    [DllImport("user32")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32")]
    static extern bool ShowWindowAsync(IntPtr window, int command);

    [DllImport("user32")]
    static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32")]
    static extern bool AllowSetForegroundWindow(int processId);

    readonly IntPtr handle;
    readonly uint processId;

    BrowserWindow(IntPtr handle)
    {
        this.handle = handle;
        GetWindowThreadProcessId(handle, out processId);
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
    public static BrowserWindow WaitForNew(HashSet<IntPtr> existing)
    {
        for (int attempt = 0; attempt < 50; attempt++)
        {
            foreach (IntPtr window in FindAll())
            {
                if (!existing.Contains(window) && Read(GetWindowText, window) == Title) return new BrowserWindow(window);
            }
            Thread.Sleep(200);
        }
        return null;
    }

    /// <summary>창을 앞으로 가져온다. 이미 닫혔으면 false를 돌려준다.</summary>
    public bool TryActivate()
    {
        uint owner;
        // 닫힌 창의 핸들이 다른 프로그램의 창에 다시 쓰였을 수 있다.
        if (GetWindowThreadProcessId(handle, out owner) == 0 || owner != processId
            || !IsWindowVisible(handle) || Read(GetClassName, handle) != ClassName) return false;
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
