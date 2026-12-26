using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Forms;

namespace DialForgeHelper
{
    static class Native
    {
        public const int WH_KEYBOARD_LL = 13;
        public const int WM_KEYDOWN = 0x0100;
        public const int WM_KEYUP = 0x0101;
        public const int WM_SYSKEYDOWN = 0x0104;
        public const int WM_SYSKEYUP = 0x0105;

        public const int VK_LSHIFT = 0xA0;
        public const int VK_RSHIFT = 0xA1;
        public const int VK_LCONTROL = 0xA2;
        public const int VK_RCONTROL = 0xA3;
        public const int VK_LMENU = 0xA4;
        public const int VK_RMENU = 0xA5;
        public const int VK_LWIN = 0x5B;
        public const int VK_RWIN = 0x5C;

        public const int VK_SHIFT = 0x10;
        public const int VK_CONTROL = 0x11;
        public const int VK_MENU = 0x12;

        public const int SWC_DESKTOP = 8;
        public const int SWFO_NEEDDISPATCH = 1;

        public delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        public struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct POINT
        {
            public int X;
            public int Y;
        }

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassNameW(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string title);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        public static extern short GetAsyncKeyState(int vKey);

        [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        public interface IServiceProvider
        {
            [PreserveSig]
            int QueryService(ref Guid guidService, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object ppvObject);
        }

        [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        public interface IShellBrowser
        {
            [PreserveSig]
            int GetWindow(out IntPtr phwnd);
        }

        public static readonly Guid SID_STopLevelBrowser = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837");
        public static readonly Guid IID_IShellBrowser = new Guid("000214E2-0000-0000-C000-000000000046");

        public static string GetClassName(IntPtr hWnd)
        {
            if (hWnd == IntPtr.Zero) return string.Empty;
            var sb = new StringBuilder(128);
            GetClassNameW(hWnd, sb, sb.Capacity);
            return sb.ToString();
        }

        public static int NormalizeVk(int vk)
        {
            switch (vk)
            {
                case VK_LSHIFT:
                case VK_RSHIFT:
                    return VK_SHIFT;
                case VK_LCONTROL:
                case VK_RCONTROL:
                    return VK_CONTROL;
                case VK_LMENU:
                case VK_RMENU:
                    return VK_MENU;
                case VK_RWIN:
                    return VK_LWIN;
                default:
                    return vk;
            }
        }

        public static bool IsModifier(int normVk)
        {
            return normVk == VK_SHIFT || normVk == VK_CONTROL || normVk == VK_MENU || normVk == VK_LWIN;
        }
    }

    static class JsonHelper
    {
        public static string Escape(string s)
        {
            if (s == null) return "";
            var sb = new StringBuilder(s.Length + 8);
            foreach (char c in s)
            {
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ') sb.AppendFormat("\\u{0:x4}", (int)c);
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        public static string BuildResult(List<string> files, int anchorX, int anchorY, bool hasAnchor, string source)
        {
            var sb = new StringBuilder();
            sb.Append("{\"files\":[");
            for (int i = 0; i < files.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append('"').Append(Escape(files[i])).Append('"');
            }
            sb.Append("],\"anchorX\":").Append(anchorX);
            sb.Append(",\"anchorY\":").Append(anchorY);
            sb.Append(",\"hasAnchor\":").Append(hasAnchor ? "true" : "false");
            sb.Append(",\"source\":\"").Append(Escape(source)).Append("\"}");
            return sb.ToString();
        }
    }

    class SelectionInspector
    {
        private object _shellApp;
        private object _shellWindows;

        private void EnsureShell()
        {
            if (_shellApp == null)
            {
                var shellType = Type.GetTypeFromProgID("Shell.Application");
                if (shellType != null)
                {
                    _shellApp = Activator.CreateInstance(shellType);
                    dynamic app = _shellApp;
                    _shellWindows = app.Windows();
                }
            }
        }

        public string QueryCurrentSelectionJson()
        {
            var files = new List<string>();
            int anchorX = 0;
            int anchorY = 0;
            bool hasAnchor = false;
            string source = "none";

            Native.POINT cursor;
            Native.GetCursorPos(out cursor);
            anchorX = cursor.X;
            anchorY = cursor.Y;

            IntPtr fg = Native.GetForegroundWindow();
            string fgCls = Native.GetClassName(fg);

            try
            {
                if (fgCls == "CabinetWClass" || fgCls == "ExploreWClass")
                {
                    source = "explorer";
                    EnsureShell();
                    if (_shellWindows != null)
                    {
                        IntPtr activeTab = Native.FindWindowExW(fg, IntPtr.Zero, "ShellTabWindowClass", null);
                        dynamic windows = _shellWindows;
                        int count = 0;
                        try { count = (int)windows.Count; } catch { count = 0; }

                        List<string> fallbackFiles = null;

                        for (int i = 0; i < count; i++)
                        {
                            try
                            {
                                dynamic win = windows.Item(i);
                                if (win == null) continue;
                                long hwndVal = Convert.ToInt64(win.HWND);
                                if (new IntPtr(hwndVal) != fg) continue;

                                bool tabMatch = (activeTab == IntPtr.Zero);
                                if (!tabMatch)
                                {
                                    try
                                    {
                                        var sp = win as Native.IServiceProvider;
                                        if (sp != null)
                                        {
                                            object sbObj;
                                            Guid sid = Native.SID_STopLevelBrowser;
                                            Guid iid = Native.IID_IShellBrowser;
                                            if (sp.QueryService(ref sid, ref iid, out sbObj) == 0 && sbObj != null)
                                            {
                                                var browser = sbObj as Native.IShellBrowser;
                                                if (browser != null)
                                                {
                                                    IntPtr tabHwnd;
                                                    if (browser.GetWindow(out tabHwnd) == 0 && tabHwnd == activeTab)
                                                    {
                                                        tabMatch = true;
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    catch { }
                                }

                                List<string> winFiles = ReadSelectedFiles(win);
                                if (tabMatch)
                                {
                                    files = winFiles;
                                    break;
                                }
                                if (fallbackFiles == null && winFiles.Count > 0)
                                {
                                    fallbackFiles = winFiles;
                                }
                            }
                            catch { }
                        }

                        if (files.Count == 0 && fallbackFiles != null)
                        {
                            files = fallbackFiles;
                        }
                    }

                    if (files.Count > 0)
                    {
                        hasAnchor = TryGetFocusedElementAnchor(fg, ref anchorX, ref anchorY);
                    }
                }
                else if (fgCls == "Progman" || fgCls == "WorkerW")
                {
                    source = "desktop";
                    EnsureShell();
                    if (_shellWindows != null)
                    {
                        try
                        {
                            dynamic windows = _shellWindows;
                            object empty1 = Type.Missing;
                            object empty2 = Type.Missing;
                            int desktopHwnd = 0;
                            dynamic desktopWin = windows.FindWindowSW(ref empty1, ref empty2, Native.SWC_DESKTOP, out desktopHwnd, Native.SWFO_NEEDDISPATCH);
                            if (desktopWin != null)
                            {
                                files = ReadSelectedFiles(desktopWin);
                            }
                        }
                        catch
                        {
                            _shellApp = null;
                            _shellWindows = null;
                        }
                    }

                    if (files.Count > 0)
                    {
                        hasAnchor = TryGetFocusedElementAnchor(fg, ref anchorX, ref anchorY);
                    }
                }
            }
            catch
            {
                _shellApp = null;
                _shellWindows = null;
            }

            return JsonHelper.BuildResult(files, anchorX, anchorY, hasAnchor, source);
        }

        private static List<string> ReadSelectedFiles(dynamic win)
        {
            var result = new List<string>();
            try
            {
                dynamic doc = win.Document;
                if (doc == null) return result;
                dynamic sel = doc.SelectedItems();
                if (sel == null) return result;
                int selCount = 0;
                try { selCount = (int)sel.Count; } catch { selCount = 0; }
                for (int j = 0; j < selCount; j++)
                {
                    try
                    {
                        dynamic item = sel.Item(j);
                        string p = item != null ? (string)item.Path : null;
                        if (!string.IsNullOrEmpty(p) && File.Exists(p))
                        {
                            result.Add(p);
                        }
                    }
                    catch { }
                }
            }
            catch { }
            return result;
        }

        private static bool TryGetFocusedElementAnchor(IntPtr fgHwnd, ref int outX, ref int outY)
        {
            try
            {
                uint fgPid;
                Native.GetWindowThreadProcessId(fgHwnd, out fgPid);

                var el = AutomationElement.FocusedElement;
                if (el == null) return false;

                int elPid = el.Current.ProcessId;
                if (elPid != (int)fgPid) return false;

                Rect rect = el.Current.BoundingRectangle;
                if (rect.IsEmpty) return false;
                if (double.IsNaN(rect.Left) || double.IsNaN(rect.Top) || double.IsNaN(rect.Width) || double.IsNaN(rect.Height)) return false;
                if (rect.Width <= 4 || rect.Height <= 4 || rect.Width > 1200 || rect.Height > 800) return false;

                outX = (int)Math.Round(rect.Left + rect.Width / 2.0);
                outY = (int)Math.Round(rect.Top + rect.Height / 2.0);
                return true;
            }
            catch
            {
                return false;
            }
        }
    }

    static class Program
    {
        private static readonly object LockObj = new object();
        private static readonly object StdoutLock = new object();
        private static readonly HashSet<int> HeldVks = new HashSet<int>();
        private static readonly HashSet<int> TargetVks = new HashSet<int> { Native.VK_MENU, 0x51 }; // Alt+Q default
        private static bool Paused = false;
        private static bool IsHotkeyActive = false;
        private static IntPtr HookHandle = IntPtr.Zero;
        private static Native.LowLevelKeyboardProc HookProcRef;
        private static SynchronizationContext UiContext;
        private static SelectionInspector Inspector;

        private static void WriteLineSafe(string line)
        {
            lock (StdoutLock)
            {
                Console.Out.WriteLine(line);
                Console.Out.Flush();
            }
        }

        private static bool AreAllTargetsHeld()
        {
            if (TargetVks.Count == 0) return false;
            foreach (int vk in TargetVks)
            {
                if (!HeldVks.Contains(vk)) return false;
            }
            return true;
        }

        private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                int msg = wParam.ToInt32();
                bool isDown = (msg == Native.WM_KEYDOWN || msg == Native.WM_SYSKEYDOWN);
                bool isUp = (msg == Native.WM_KEYUP || msg == Native.WM_SYSKEYUP);

                if (isDown || isUp)
                {
                    var kb = (Native.KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(Native.KBDLLHOOKSTRUCT));
                    int normVk = Native.NormalizeVk((int)kb.vkCode);

                    bool fireDown = false;
                    bool fireUp = false;
                    bool suppressKey = false;

                    lock (LockObj)
                    {
                        if (isDown)
                        {
                            bool alreadyHeld = HeldVks.Contains(normVk);
                            HeldVks.Add(normVk);

                            if (!Paused && TargetVks.Count > 0)
                            {
                                if (IsHotkeyActive)
                                {
                                    // Suppress non-modifier key repeats while hotkey dial is held open
                                    if (!Native.IsModifier(normVk) && TargetVks.Contains(normVk))
                                    {
                                        suppressKey = true;
                                    }
                                }
                                else if (!alreadyHeld && AreAllTargetsHeld())
                                {
                                    IsHotkeyActive = true;
                                    fireDown = true;
                                    if (!Native.IsModifier(normVk) && TargetVks.Count > 1)
                                    {
                                        suppressKey = true;
                                    }
                                }
                            }
                        }
                        else if (isUp)
                        {
                            HeldVks.Remove(normVk);
                            if (IsHotkeyActive && TargetVks.Contains(normVk))
                            {
                                IsHotkeyActive = false;
                                fireUp = true;
                            }
                        }
                    }

                    if (fireDown && UiContext != null)
                    {
                        UiContext.Post(_ =>
                        {
                            string json = Inspector.QueryCurrentSelectionJson();
                            WriteLineSafe("HOTKEY_DOWN:" + json);
                        }, null);
                    }
                    else if (fireUp)
                    {
                        WriteLineSafe("HOTKEY_UP");
                    }

                    if (suppressKey)
                    {
                        return (IntPtr)1;
                    }
                }
            }

            return Native.CallNextHookEx(HookHandle, nCode, wParam, lParam);
        }

        private static void StartStdinReader()
        {
            var thread = new Thread(() =>
            {
                try
                {
                    string line;
                    while ((line = Console.In.ReadLine()) != null)
                    {
                        string cmd = line.Trim();
                        if (cmd.Length == 0) continue;

                        if (cmd == "EXIT")
                        {
                            if (UiContext != null) UiContext.Post(_ => Application.ExitThread(), null);
                            else Environment.Exit(0);
                            break;
                        }
                        else if (cmd == "PAUSE")
                        {
                            lock (LockObj)
                            {
                                Paused = true;
                                if (IsHotkeyActive)
                                {
                                    IsHotkeyActive = false;
                                    WriteLineSafe("HOTKEY_UP");
                                }
                            }
                        }
                        else if (cmd == "RESUME")
                        {
                            lock (LockObj)
                            {
                                Paused = false;
                                HeldVks.Clear();
                            }
                        }
                        else if (cmd.StartsWith("SET_HOTKEY:"))
                        {
                            string raw = cmd.Substring("SET_HOTKEY:".Length);
                            var parsed = new HashSet<int>();
                            foreach (var tok in raw.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries))
                            {
                                int vk;
                                if (int.TryParse(tok.Trim(), out vk) && vk > 0 && vk < 256)
                                {
                                    parsed.Add(Native.NormalizeVk(vk));
                                }
                            }
                            lock (LockObj)
                            {
                                if (parsed.Count > 0)
                                {
                                    TargetVks.Clear();
                                    foreach (int vk in parsed) TargetVks.Add(vk);
                                    IsHotkeyActive = false;
                                    HeldVks.Clear();
                                }
                            }
                            WriteLineSafe("HOTKEY_SET_OK");
                        }
                        else if (cmd == "QUERY_NOW")
                        {
                            if (UiContext != null)
                            {
                                UiContext.Post(_ =>
                                {
                                    string json = Inspector.QueryCurrentSelectionJson();
                                    WriteLineSafe("QUERY_RESULT:" + json);
                                }, null);
                            }
                        }
                    }
                }
                catch { }
                if (UiContext != null) UiContext.Post(_ => Application.ExitThread(), null);
            });
            thread.IsBackground = true;
            thread.Start();
        }

        [STAThread]
        static void Main()
        {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;

            try { Native.SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch { }

            Inspector = new SelectionInspector();
            var formContext = new ApplicationContext();
            UiContext = new WindowsFormsSynchronizationContext();
            SynchronizationContext.SetSynchronizationContext(UiContext);

            HookProcRef = HookCallback;
            using (var curProc = Process.GetCurrentProcess())
            using (var curMod = curProc.MainModule)
            {
                HookHandle = Native.SetWindowsHookEx(Native.WH_KEYBOARD_LL, HookProcRef, Native.GetModuleHandle(curMod.ModuleName), 0);
            }

            StartStdinReader();
            WriteLineSafe("READY");

            Application.Run(formContext);

            if (HookHandle != IntPtr.Zero)
            {
                Native.UnhookWindowsHookEx(HookHandle);
                HookHandle = IntPtr.Zero;
            }
        }
    }
}
