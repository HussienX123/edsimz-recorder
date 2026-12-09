using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

namespace EdSimzNative
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DEVMODEW
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
        public short dmSpecVersion;
        public short dmDriverVersion;
        public short dmSize;
        public short dmDriverExtra;
        public int dmFields;
        public int dmPositionX;
        public int dmPositionY;
        public int dmDisplayOrientation;
        public int dmDisplayFixedOutput;
        public short dmColor;
        public short dmDuplex;
        public short dmYResolution;
        public short dmTTOption;
        public short dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
        public short dmLogPixels;
        public int dmBitsPerPel;
        public int dmPelsWidth;
        public int dmPelsHeight;
        public int dmDisplayFlags;
        public int dmDisplayFrequency;
        public int dmICMMethod;
        public int dmICMIntent;
        public int dmMediaType;
        public int dmDitherType;
        public int dmReserved1;
        public int dmReserved2;
        public int dmPanningWidth;
        public int dmPanningHeight;
    }

    internal static class Win32
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct POINT { public int X; public int Y; }

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left, Top, Right, Bottom; }

        [StructLayout(LayoutKind.Sequential)]
        public struct CURSORINFO
        {
            public int cbSize;
            public int flags;
            public IntPtr hCursor;
            public POINT ptScreenPos;
        }

        [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern bool EnumDisplaySettingsW(string lpszDeviceName, int iModeNum, ref DEVMODEW lpDevMode);
        [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
        [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);
        [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr hmon, int dpiType, out uint dpiX, out uint dpiY);
        [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT rect, int size);
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
        [DllImport("user32.dll")] public static extern bool GetCursorInfo(ref CURSORINFO pci);
        [DllImport("user32.dll")] public static extern IntPtr LoadCursor(IntPtr hInstance, int lpCursorName);
        [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
        [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
        [DllImport("gdi32.dll")] public static extern int SetStretchBltMode(IntPtr hdc, int mode);
        [DllImport("gdi32.dll")]
        public static extern bool StretchBlt(
            IntPtr hdcDest, int xDest, int yDest, int wDest, int hDest,
            IntPtr hdcSrc, int xSrc, int ySrc, int wSrc, int hSrc,
            int rop
        );

        public static void EnablePerMonitorV2()
        {
            try
            {
                IntPtr r = SetProcessDpiAwarenessContext(new IntPtr(-4));
                if (r == IntPtr.Zero) r = SetProcessDpiAwarenessContext(new IntPtr(-3));
                if (r == IntPtr.Zero) SetProcessDPIAware();
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }
        }
    }

    internal static class DisplayCommands
    {
        private struct ScreenBoundsInfo
        {
            public string DeviceName;
            public bool IsPrimary;
            public int X, Y, W, H;
            public double ScaleFactor;
        }

        private static List<ScreenBoundsInfo> QueryScreens(out int minX, out int minY, out int maxX, out int maxY)
        {
            Screen[] raw = Screen.AllScreens;
            Array.Sort(raw, (a, b) =>
            {
                if (a.Primary != b.Primary) return a.Primary ? -1 : 1;
                if (a.Bounds.Left != b.Bounds.Left) return a.Bounds.Left.CompareTo(b.Bounds.Left);
                return a.Bounds.Top.CompareTo(b.Bounds.Top);
            });

            minX = int.MaxValue; minY = int.MaxValue;
            maxX = int.MinValue; maxY = int.MinValue;
            var list = new List<ScreenBoundsInfo>(raw.Length);

            foreach (var s in raw)
            {
                DEVMODEW dm = new DEVMODEW();
                dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODEW));
                int bx, by, bw, bh;
                if (Win32.EnumDisplaySettingsW(s.DeviceName, -1, ref dm) && dm.dmPelsWidth > 64 && dm.dmPelsHeight > 64)
                {
                    bx = dm.dmPositionX;
                    by = dm.dmPositionY;
                    bw = dm.dmPelsWidth;
                    bh = dm.dmPelsHeight;
                }
                else
                {
                    bx = s.Bounds.Left;
                    by = s.Bounds.Top;
                    bw = s.Bounds.Width;
                    bh = s.Bounds.Height;
                }

                if (bx < minX) minX = bx;
                if (by < minY) minY = by;
                if (bx + bw > maxX) maxX = bx + bw;
                if (by + bh > maxY) maxY = by + bh;

                var pt = new Win32.POINT { X = bx + bw / 2, Y = by + bh / 2 };
                IntPtr hm = Win32.MonitorFromPoint(pt, 2);
                uint dx = 96, dy = 96;
                try { Win32.GetDpiForMonitor(hm, 0, out dx, out dy); } catch { }
                double sf = Math.Round(dx / 96.0, 3);
                if (sf <= 0.25) sf = 1.0;

                list.Add(new ScreenBoundsInfo
                {
                    DeviceName = s.DeviceName,
                    IsPrimary = s.Primary,
                    X = bx,
                    Y = by,
                    W = bw,
                    H = bh,
                    ScaleFactor = sf
                });
            }
            return list;
        }

        private static Bitmap CaptureThumbBitmap(int sx, int sy, int sw, int sh, int targetW)
        {
            IntPtr srcDc = IntPtr.Zero;
            try
            {
                int thW = Math.Max(64, targetW);
                int thH = Math.Max(36, (int)Math.Round(thW * (sh / (double)Math.Max(1, sw))));
                var thumb = new Bitmap(thW, thH, PixelFormat.Format24bppRgb);
                srcDc = Win32.GetDC(IntPtr.Zero);
                if (srcDc != IntPtr.Zero)
                {
                    using (var g = Graphics.FromImage(thumb))
                    {
                        IntPtr destDc = g.GetHdc();
                        try
                        {
                            // Direct HALFTONE StretchBlt straight into tiny thumbnail (skips 8.3 MB full-screen bitmap copy!)
                            Win32.SetStretchBltMode(destDc, 4);
                            Win32.StretchBlt(destDc, 0, 0, thW, thH, srcDc, sx, sy, sw, sh, 0x00CC0020);
                        }
                        finally
                        {
                            g.ReleaseHdc(destDc);
                        }
                    }
                    return thumb;
                }
                thumb.Dispose();
                return null;
            }
            catch
            {
                return null;
            }
            finally
            {
                if (srcDc != IntPtr.Zero) Win32.ReleaseDC(IntPtr.Zero, srcDc);
            }
        }

        private static string BitmapToJpegBase64(Bitmap bmp)
        {
            if (bmp == null) return "";
            try
            {
                using (var ms = new MemoryStream())
                {
                    bmp.Save(ms, ImageFormat.Jpeg);
                    return Convert.ToBase64String(ms.ToArray());
                }
            }
            catch
            {
                return "";
            }
        }

        public static void RunMonitors(bool captureThumbs, string hwndCsv)
        {
            int minX, minY, maxX, maxY;
            var screens = QueryScreens(out minX, out minY, out maxX, out maxY);

            int vx, vy, vw, vh;
            if (screens.Count > 0 && maxX > minX && maxY > minY)
            {
                vx = minX; vy = minY; vw = maxX - minX; vh = maxY - minY;
            }
            else
            {
                vx = Win32.GetSystemMetrics(76);
                vy = Win32.GetSystemMetrics(77);
                vw = Win32.GetSystemMetrics(78);
                vh = Win32.GetSystemMetrics(79);
            }

            var monThumbs = new List<Bitmap>(screens.Count);
            var monRows = new List<string>(screens.Count);
            try
            {
                foreach (var s in screens)
                {
                    Bitmap th = captureThumbs ? CaptureThumbBitmap(s.X, s.Y, s.W, s.H, 384) : null;
                    monThumbs.Add(th);
                    string b64 = BitmapToJpegBase64(th);
                    string prim = s.IsPrimary ? "1" : "0";
                    monRows.Add(
                        "MON|" + s.DeviceName + "|" + prim + "|" + s.X + "|" + s.Y + "|" + s.W + "|" + s.H + "|" +
                        s.ScaleFactor.ToString(CultureInfo.InvariantCulture) + "|" + b64
                    );
                }

                string panoB64 = "";
                if (captureThumbs && screens.Count > 1 && vw > 64 && vh > 64)
                {
                    int pW = 480;
                    int pH = Math.Max(48, (int)Math.Round(pW * (vh / (double)vw)));
                    using (var pano = new Bitmap(pW, pH, PixelFormat.Format24bppRgb))
                    {
                        using (var gp = Graphics.FromImage(pano))
                        {
                            gp.Clear(Color.FromArgb(18, 18, 20));
                            gp.InterpolationMode = InterpolationMode.Bilinear;
                            for (int i = 0; i < screens.Count; i++)
                            {
                                var th = monThumbs[i];
                                if (th == null) continue;
                                var sc = screens[i];
                                float dx = (float)((sc.X - vx) / (double)vw * pW);
                                float dy = (float)((sc.Y - vy) / (double)vh * pH);
                                float dw = (float)(sc.W / (double)vw * pW);
                                float dh = (float)(sc.H / (double)vh * pH);
                                gp.DrawImage(th, dx, dy, dw, dh);
                            }
                        }
                        panoB64 = BitmapToJpegBase64(pano);
                    }
                }

                Console.Out.WriteLine("VIRT|" + vx + "|" + vy + "|" + vw + "|" + vh + "|" + panoB64);
                foreach (var row in monRows)
                {
                    Console.Out.WriteLine(row);
                }
            }
            finally
            {
                foreach (var th in monThumbs)
                {
                    if (th != null) th.Dispose();
                }
            }

            if (!string.IsNullOrWhiteSpace(hwndCsv))
            {
                string[] parts = hwndCsv.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                int rectSize = Marshal.SizeOf(typeof(Win32.RECT));
                foreach (var p in parts)
                {
                    long id;
                    if (!long.TryParse(p.Trim(), out id) || id <= 0) continue;
                    IntPtr ptr = new IntPtr(id);
                    Win32.RECT r;
                    int hr = Win32.DwmGetWindowAttribute(ptr, 9, out r, rectSize);
                    if (hr != 0) Win32.GetWindowRect(ptr, out r);
                    int w = r.Right - r.Left;
                    int h = r.Bottom - r.Top;
                    if (w > 32 && h > 32)
                    {
                        Console.Out.WriteLine("WIN|" + id + "|" + r.Left + "|" + r.Top + "|" + w + "|" + h);
                    }
                }
            }
        }

        public static void RunShotRect(int x, int y, int w, int h, string outPath)
        {
            using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
                }
                bmp.Save(outPath, ImageFormat.Png);
            }
        }

        public static void RunSnipAll(string outDir)
        {
            int minX, minY, maxX, maxY;
            var screens = QueryScreens(out minX, out minY, out maxX, out maxY);
            var bitmaps = new List<Tuple<Bitmap, ScreenBoundsInfo>>(screens.Count);

            try
            {
                for (int i = 0; i < screens.Count; i++)
                {
                    var s = screens[i];
                    string outFile = Path.Combine(outDir, "mon_" + i + ".png");
                    var bmp = new Bitmap(s.W, s.H, PixelFormat.Format32bppArgb);
                    using (var g = Graphics.FromImage(bmp))
                    {
                        g.CopyFromScreen(s.X, s.Y, 0, 0, new Size(s.W, s.H), CopyPixelOperation.SourceCopy);
                    }
                    bmp.Save(outFile, ImageFormat.Png);
                    bitmaps.Add(Tuple.Create(bmp, s));
                    string prim = s.IsPrimary ? "1" : "0";
                    Console.Out.WriteLine(
                        "MON|" + i + "|" + prim + "|" + s.X + "|" + s.Y + "|" + s.W + "|" + s.H + "|" +
                        s.ScaleFactor.ToString(CultureInfo.InvariantCulture) + "|" + outFile
                    );
                }

                if (bitmaps.Count > 0 && maxX > minX && maxY > minY)
                {
                    int vw = maxX - minX;
                    int vh = maxY - minY;
                    string allFile = Path.Combine(outDir, "all_screens.png");
                    if (bitmaps.Count == 1)
                    {
                        File.Copy(Path.Combine(outDir, "mon_0.png"), allFile, true);
                    }
                    else
                    {
                        using (var allBmp = new Bitmap(vw, vh, PixelFormat.Format32bppArgb))
                        {
                            using (var ga = Graphics.FromImage(allBmp))
                            {
                                ga.Clear(Color.FromArgb(255, 12, 12, 14));
                                foreach (var pair in bitmaps)
                                {
                                    ga.DrawImage(pair.Item1, pair.Item2.X - minX, pair.Item2.Y - minY, pair.Item2.W, pair.Item2.H);
                                }
                            }
                            allBmp.Save(allFile, ImageFormat.Png);
                        }
                    }
                    Console.Out.WriteLine("ALL|" + minX + "|" + minY + "|" + vw + "|" + vh + "|" + allFile);
                }
            }
            finally
            {
                foreach (var pair in bitmaps)
                {
                    pair.Item1.Dispose();
                }
            }
        }
    }

    internal static class CursorAndUiaProbe
    {
        private static readonly IntPtr hIBeam = Win32.LoadCursor(IntPtr.Zero, 32513);
        private static readonly IntPtr hWait = Win32.LoadCursor(IntPtr.Zero, 32514);
        private static readonly IntPtr hCross = Win32.LoadCursor(IntPtr.Zero, 32515);
        private static readonly IntPtr hSizeNWSE = Win32.LoadCursor(IntPtr.Zero, 32642);
        private static readonly IntPtr hSizeNESW = Win32.LoadCursor(IntPtr.Zero, 32643);
        private static readonly IntPtr hSizeWE = Win32.LoadCursor(IntPtr.Zero, 32644);
        private static readonly IntPtr hSizeNS = Win32.LoadCursor(IntPtr.Zero, 32645);
        private static readonly IntPtr hSizeAll = Win32.LoadCursor(IntPtr.Zero, 32646);
        private static readonly IntPtr hNo = Win32.LoadCursor(IntPtr.Zero, 32648);
        private static readonly IntPtr hHand = Win32.LoadCursor(IntPtr.Zero, 32649);

        private static string Classify(out int x, out int y, out int buttons)
        {
            var ci = new Win32.CURSORINFO { cbSize = Marshal.SizeOf(typeof(Win32.CURSORINFO)) };
            x = 0; y = 0; buttons = 0;
            if ((Win32.GetAsyncKeyState(0x01) & 0x8000) != 0) buttons |= 1;
            if ((Win32.GetAsyncKeyState(0x02) & 0x8000) != 0) buttons |= 2;
            if ((Win32.GetAsyncKeyState(0x04) & 0x8000) != 0) buttons |= 4;
            if (!Win32.GetCursorInfo(ref ci)) return "default";
            x = ci.ptScreenPos.X;
            y = ci.ptScreenPos.Y;
            IntPtr h = ci.hCursor;
            if (h == hHand) return "pointer";
            if (h == hIBeam) return "text";
            if (h == hWait) return "wait";
            if (h == hCross) return "crosshair";
            if (h == hSizeWE) return "ew-resize";
            if (h == hSizeNS) return "ns-resize";
            if (h == hSizeAll || h == hSizeNWSE || h == hSizeNESW) return "move";
            if (h == hNo) return "not-allowed";
            return "default";
        }

        public static void RunLoop(bool fullMode)
        {
            string prevShape = "";
            int prevBtns = 0, prevX = -99999, prevY = -99999;
            string prevFocusSig = "";
            int tick = 0;
            int focusEvery = fullMode ? 10 : 4;

            while (true)
            {
                int x, y, btns;
                string shape = Classify(out x, out y, out btns);
                if (fullMode)
                {
                    if (shape != prevShape || btns != prevBtns || x != prevX || y != prevY)
                    {
                        Console.Out.WriteLine(shape + "|" + x + "|" + y + "|" + btns);
                        Console.Out.Flush();
                        prevShape = shape; prevBtns = btns; prevX = x; prevY = y;
                    }
                }
                else
                {
                    if (shape != prevShape)
                    {
                        Console.Out.WriteLine("SHAPE|" + shape);
                        Console.Out.Flush();
                        prevShape = shape;
                    }
                }

                tick++;
                if (tick % focusEvery == 0)
                {
                    try
                    {
                        AutomationElement el = AutomationElement.FocusedElement;
                        if (el != null)
                        {
                            string ct = el.Current.ControlType.ProgrammaticName;
                            string kind = "";
                            if (ct == "ControlType.Edit") kind = "edit";
                            else if (ct == "ControlType.ComboBox") kind = "combo";
                            else if (ct == "ControlType.Document") kind = "document";

                            if (kind.Length > 0)
                            {
                                var r = el.Current.BoundingRectangle;
                                if (!double.IsInfinity(r.Width) && !double.IsNaN(r.Width))
                                {
                                    int fx = (int)Math.Round(r.X);
                                    int fy = (int)Math.Round(r.Y);
                                    int fw = (int)Math.Round(r.Width);
                                    int fh = (int)Math.Round(r.Height);
                                    int maxH = kind == "document" ? 420 : 640;
                                    if (fw >= 28 && fh >= 14 && fw <= 2200 && fh <= maxH)
                                    {
                                        string sig = kind + "|" + fx + "|" + fy + "|" + fw + "|" + fh;
                                        if (sig != prevFocusSig)
                                        {
                                            prevFocusSig = sig;
                                            Console.Out.WriteLine("FOCUS|" + sig);
                                            Console.Out.Flush();
                                        }
                                    }
                                }
                            }
                            else
                            {
                                prevFocusSig = "";
                            }
                        }
                    }
                    catch { }
                }

                Thread.Sleep(fullMode ? 12 : 32);
            }
        }
    }

    internal static class WasapiHelper
    {
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class MMDeviceEnumeratorComObject { }

        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
            int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
            int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
        }

        [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceCollection
        {
            int GetCount(out uint pcDevices);
            int Item(uint nDevice, out IMMDevice ppDevice);
        }

        [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
            int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
            int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
            int GetState(out int pdwState);
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROPERTYKEY { public Guid fmtid; public uint pid; }

        [StructLayout(LayoutKind.Explicit)]
        private struct PROPVARIANT
        {
            [FieldOffset(0)] public ushort vt;
            [FieldOffset(8)] public IntPtr pszVal;
        }

        [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IPropertyStore
        {
            int GetCount(out uint cProps);
            int GetAt(uint iProp, out PROPERTYKEY pkey);
            int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        }

        [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioClient
        {
            int Initialize(int ShareMode, uint StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
            int GetBufferSize(out uint pNumBufferFrames);
            int GetStreamLatency(out long phnsLatency);
            int GetCurrentPadding(out uint pNumPaddingFrames);
            int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
            int GetMixFormat(out IntPtr ppDeviceFormat);
            int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
            int Start();
            int Stop();
            int Reset();
            int SetEventHandle(IntPtr eventHandle);
            int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
        }

        [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioCaptureClient
        {
            int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
            int ReleaseBuffer(uint NumFramesRead);
            int GetNextPacketSize(out uint pNumFramesInNextPacket);
        }

        [DllImport("ole32.dll")]
        private static extern int PropVariantClear(ref PROPVARIANT pvar);

        private static string GetFriendlyName(IMMDevice dev)
        {
            try
            {
                IPropertyStore store;
                if (dev.OpenPropertyStore(0, out store) != 0 || store == null) return "System Output";
                var pkey = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
                PROPVARIANT pv;
                if (store.GetValue(ref pkey, out pv) == 0 && pv.vt == 31 && pv.pszVal != IntPtr.Zero)
                {
                    string s = Marshal.PtrToStringUni(pv.pszVal);
                    PropVariantClear(ref pv);
                    if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                }
                PropVariantClear(ref pv);
            }
            catch { }
            return "System Output";
        }

        public static void PrintRenderEndpoints()
        {
            var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            string defaultId = "";
            try
            {
                IMMDevice defDev;
                if (enumerator.GetDefaultAudioEndpoint(0, 1, out defDev) == 0 && defDev != null)
                {
                    defDev.GetId(out defaultId);
                }
            }
            catch { }

            IMMDeviceCollection col;
            if (enumerator.EnumAudioEndpoints(0, 1, out col) != 0 || col == null) return;
            uint count;
            col.GetCount(out count);
            for (uint i = 0; i < count; i++)
            {
                IMMDevice dev;
                if (col.Item(i, out dev) == 0 && dev != null)
                {
                    string id;
                    dev.GetId(out id);
                    string name = GetFriendlyName(dev).Replace("|", "/");
                    string isDef = (!string.IsNullOrEmpty(defaultId) && string.Equals(id, defaultId, StringComparison.OrdinalIgnoreCase)) ? "1" : "0";
                    Console.Out.WriteLine("DEV|" + id + "|" + isDef + "|" + name);
                }
            }
        }

        private static volatile bool s_paused;
        private static volatile bool s_stopping;

        public static void RecordLoopbackToWav(string deviceId, string wavPath)
        {
            s_paused = false;
            s_stopping = false;

            var cmdThread = new Thread(() =>
            {
                try
                {
                    string line;
                    while ((line = Console.In.ReadLine()) != null)
                    {
                        string cmd = line.Trim().ToUpperInvariant();
                        if (cmd == "PAUSE") s_paused = true;
                        else if (cmd == "RESUME") s_paused = false;
                        else if (cmd == "STOP") { s_stopping = true; break; }
                    }
                }
                catch { }
            }) { IsBackground = true };
            cmdThread.Start();

            var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            IMMDevice device = null;
            if (!string.IsNullOrWhiteSpace(deviceId) && !string.Equals(deviceId, "default", StringComparison.OrdinalIgnoreCase))
            {
                enumerator.GetDevice(deviceId, out device);
            }
            if (device == null)
            {
                int hrDef = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
                if (hrDef != 0 || device == null) throw new Exception("No active system audio output found");
            }

            var iidAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
            object clientObj;
            int hrAct = device.Activate(ref iidAudioClient, 23, IntPtr.Zero, out clientObj);
            if (hrAct != 0 || clientObj == null) throw new Exception("IAudioClient Activate failed: " + hrAct);
            var client = (IAudioClient)clientObj;

            IntPtr mixFmtPtr;
            int hrFmt = client.GetMixFormat(out mixFmtPtr);
            if (hrFmt != 0 || mixFmtPtr == IntPtr.Zero) throw new Exception("GetMixFormat failed: " + hrFmt);

            ushort wFormatTag = (ushort)Marshal.ReadInt16(mixFmtPtr, 0);
            int channels = Marshal.ReadInt16(mixFmtPtr, 2);
            int sampleRate = Marshal.ReadInt32(mixFmtPtr, 4);
            int blockAlign = Marshal.ReadInt16(mixFmtPtr, 12);
            int bitsPerSample = Marshal.ReadInt16(mixFmtPtr, 14);
            bool isFloat = (wFormatTag == 3);
            if (wFormatTag == 0xFFFE)
            {
                byte[] subGuidBytes = new byte[16];
                Marshal.Copy(IntPtr.Add(mixFmtPtr, 24), subGuidBytes, 0, 16);
                if (new Guid(subGuidBytes) == new Guid("00000003-0000-0010-8000-00aa00389b71")) isFloat = true;
            }

            const int outChannels = 2;
            const int outBlockAlign = 4;

            int hrInit = client.Initialize(0, 0x00020000u, 10000000L, 0L, mixFmtPtr, IntPtr.Zero);
            if (hrInit != 0)
            {
                Marshal.FreeCoTaskMem(mixFmtPtr);
                throw new Exception("IAudioClient Initialize loopback failed: 0x" + hrInit.ToString("X8"));
            }

            var iidCapture = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
            object capObj;
            int hrCap = client.GetService(ref iidCapture, out capObj);
            if (hrCap != 0 || capObj == null)
            {
                Marshal.FreeCoTaskMem(mixFmtPtr);
                throw new Exception("GetService IAudioCaptureClient failed: " + hrCap);
            }
            var capture = (IAudioCaptureClient)capObj;

            using (var fs = new FileStream(wavPath, FileMode.Create, FileAccess.ReadWrite, FileShare.Read))
            using (var bw = new BinaryWriter(fs))
            {
                bw.Write(Encoding.ASCII.GetBytes("RIFF"));
                bw.Write((uint)36);
                bw.Write(Encoding.ASCII.GetBytes("WAVE"));
                bw.Write(Encoding.ASCII.GetBytes("fmt "));
                bw.Write((uint)16);
                bw.Write((ushort)1);
                bw.Write((ushort)outChannels);
                bw.Write((uint)sampleRate);
                bw.Write((uint)(sampleRate * outBlockAlign));
                bw.Write((ushort)outBlockAlign);
                bw.Write((ushort)16);
                bw.Write(Encoding.ASCII.GetBytes("data"));
                bw.Write((uint)0);

                client.Start();
                Console.Out.WriteLine("READY|" + sampleRate);
                Console.Out.Flush();

                var activeClock = Stopwatch.StartNew();
                bool wasPaused = false;
                long totalFramesWritten = 0;
                byte[] silenceChunk = new byte[4096 * outBlockAlign];
                long lastPeakMs = 0;
                float windowPeak = 0f;

                while (!s_stopping)
                {
                    bool pausedNow = s_paused;
                    if (pausedNow != wasPaused)
                    {
                        if (pausedNow) activeClock.Stop();
                        else activeClock.Start();
                        wasPaused = pausedNow;
                    }

                    uint packetFrames;
                    capture.GetNextPacketSize(out packetFrames);
                    bool hadPackets = false;

                    while (packetFrames > 0)
                    {
                        hadPackets = true;
                        IntPtr dataPtr;
                        uint numFrames, flags;
                        ulong devPos, qpcPos;
                        if (capture.GetBuffer(out dataPtr, out numFrames, out flags, out devPos, out qpcPos) != 0) break;

                        if (!pausedNow && numFrames > 0)
                        {
                            bool silentFlag = (flags & 0x2) != 0;
                            byte[] outBuf = new byte[numFrames * outBlockAlign];
                            if (!silentFlag && dataPtr != IntPtr.Zero)
                            {
                                int rawLen = (int)numFrames * blockAlign;
                                byte[] raw = new byte[rawLen];
                                Marshal.Copy(dataPtr, raw, 0, rawLen);
                                int bytesPerCh = Math.Max(1, bitsPerSample / 8);

                                for (int f = 0; f < numFrames; f++)
                                {
                                    int baseOff = f * blockAlign;
                                    float L = 0f, R = 0f;
                                    if (isFloat && bitsPerSample == 32)
                                    {
                                        L = BitConverter.ToSingle(raw, baseOff);
                                        R = channels > 1 ? BitConverter.ToSingle(raw, baseOff + 4) : L;
                                    }
                                    else if (bitsPerSample == 16)
                                    {
                                        L = BitConverter.ToInt16(raw, baseOff) / 32768f;
                                        R = channels > 1 ? BitConverter.ToInt16(raw, baseOff + 2) / 32768f : L;
                                    }
                                    else if (bitsPerSample == 32)
                                    {
                                        L = BitConverter.ToInt32(raw, baseOff) / 2147483648f;
                                        R = channels > 1 ? BitConverter.ToInt32(raw, baseOff + bytesPerCh) / 2147483648f : L;
                                    }
                                    float absMax = Math.Max(Math.Abs(L), Math.Abs(R));
                                    if (absMax > windowPeak) windowPeak = absMax;

                                    short sL = (short)Math.Max(-32768, Math.Min(32767, (int)Math.Round(L * 32767f)));
                                    short sR = (short)Math.Max(-32768, Math.Min(32767, (int)Math.Round(R * 32767f)));
                                    int outOff = f * 4;
                                    outBuf[outOff] = (byte)(sL & 0xFF);
                                    outBuf[outOff + 1] = (byte)((sL >> 8) & 0xFF);
                                    outBuf[outOff + 2] = (byte)(sR & 0xFF);
                                    outBuf[outOff + 3] = (byte)((sR >> 8) & 0xFF);
                                }
                            }
                            bw.Write(outBuf);
                            totalFramesWritten += numFrames;
                        }

                        capture.ReleaseBuffer(numFrames);
                        capture.GetNextPacketSize(out packetFrames);
                    }

                    if (!pausedNow && !hadPackets)
                    {
                        long expectedFrames = (activeClock.ElapsedMilliseconds * sampleRate) / 1000L;
                        long deficit = expectedFrames - totalFramesWritten;
                        if (deficit >= (sampleRate / 25))
                        {
                            int padFrames = (int)Math.Min(4096L, deficit);
                            bw.Write(silenceChunk, 0, padFrames * outBlockAlign);
                            totalFramesWritten += padFrames;
                        }
                    }

                    if (!pausedNow && activeClock.ElapsedMilliseconds - lastPeakMs >= 45)
                    {
                        lastPeakMs = activeClock.ElapsedMilliseconds;
                        float pk = Math.Min(1f, windowPeak * 1.85f);
                        windowPeak = 0f;
                        Console.Out.WriteLine("PEAK|" + pk.ToString("0.000", CultureInfo.InvariantCulture));
                        Console.Out.Flush();
                    }

                    Thread.Sleep(8);
                }

                client.Stop();
                long dataBytes = totalFramesWritten * outBlockAlign;
                fs.Seek(4, SeekOrigin.Begin);
                bw.Write((uint)(36 + dataBytes));
                fs.Seek(40, SeekOrigin.Begin);
                bw.Write((uint)dataBytes);
                bw.Flush();
            }

            Marshal.FreeCoTaskMem(mixFmtPtr);
            Console.Out.WriteLine("DONE");
            Console.Out.Flush();
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length == 0) return 1;
            Win32.EnablePerMonitorV2();
            string cmd = args[0].ToLowerInvariant();
            try
            {
                switch (cmd)
                {
                    case "startup-init":
                        DisplayCommands.RunMonitors(true, "");
                        WasapiHelper.PrintRenderEndpoints();
                        return 0;

                    case "monitors":
                        bool thumbs = args.Length > 1 && args[1] == "1";
                        string hwnds = args.Length > 2 ? args[2] : "";
                        DisplayCommands.RunMonitors(thumbs, hwnds);
                        return 0;

                    case "shot-rect":
                        if (args.Length < 6) return 2;
                        DisplayCommands.RunShotRect(
                            int.Parse(args[1]),
                            int.Parse(args[2]),
                            int.Parse(args[3]),
                            int.Parse(args[4]),
                            args[5]
                        );
                        return 0;

                    case "snip-all":
                        if (args.Length < 2) return 2;
                        DisplayCommands.RunSnipAll(args[1]);
                        return 0;

                    case "cursor-probe":
                        bool full = args.Length > 1 && args[1] == "1";
                        CursorAndUiaProbe.RunLoop(full);
                        return 0;

                    case "audio-list":
                        WasapiHelper.PrintRenderEndpoints();
                        return 0;

                    case "audio-record":
                        if (args.Length < 3) return 2;
                        WasapiHelper.RecordLoopbackToWav(args[1], args[2]);
                        return 0;

                    default:
                        return 2;
                }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }
    }
}
