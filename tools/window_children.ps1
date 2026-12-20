<#
.SYNOPSIS
  List the Cosmic Byte app's windows: every top-level window of its process and their child
  controls (class, text, position inside the main window). Read-only research helper.
#>
param([string]$ProcessName = 'Gaming Mouse 3.0')
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Kids {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static List<IntPtr> Tops(uint pid) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  public static List<IntPtr> Children(IntPtr parent) {
    var list = new List<IntPtr>();
    EnumChildWindows(parent, (h, l) => { list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  public static string Describe(IntPtr h, RECT origin) {
    var c = new StringBuilder(256); GetClassName(h, c, 256);
    var t = new StringBuilder(256); GetWindowText(h, t, 256);
    RECT r; GetWindowRect(h, out r);
    return String.Format("0x{0:X} {1} '{2}' at {3},{4} size {5}x{6}{7}", h.ToInt64(), c, t,
      r.Left - origin.Left, r.Top - origin.Top, r.Right - r.Left, r.Bottom - r.Top, IsWindowVisible(h) ? "" : " (hidden)");
  }
}
'@
[void][Kids]::SetProcessDPIAware()
$proc = Get-Process -Name $ProcessName | Select-Object -First 1
$main = $proc.MainWindowHandle
$origin = New-Object Kids+RECT
[void][Kids]::GetWindowRect($main, [ref]$origin)
foreach ($top in [Kids]::Tops([uint32]$proc.Id)) {
  if (-not [Kids]::IsWindowVisible($top) -and $top -ne $main) { continue }
  "TOP " + [Kids]::Describe($top, $origin)
  foreach ($kid in [Kids]::Children($top)) { "    " + [Kids]::Describe($kid, $origin) }
}
