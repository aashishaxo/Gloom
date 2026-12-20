<#
.SYNOPSIS
  Post a left click to one of the Cosmic Byte app's top-level windows, picked by its title
  (for example 'MainMenuDlg', the effect menu popup). Coordinates are inside that window.
  The real pointer does not move. Research helper for the Orcus lighting work.
#>
param(
  [Parameter(Mandatory)][string]$Window,
  [Parameter(Mandatory)][int]$X,
  [Parameter(Mandatory)][int]$Y,
  [string]$ProcessName = 'Gaming Mouse 3.0'
)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Clk {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static IntPtr Find(uint pid, string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      if (p == pid && IsWindowVisible(h) && t.ToString().Trim() == title) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
[void][Clk]::SetProcessDPIAware()
$proc = Get-Process -Name $ProcessName | Select-Object -First 1
$h = [Clk]::Find([uint32]$proc.Id, $Window)
if ($h -eq [IntPtr]::Zero) { throw "No visible '$Window' window" }
$l = [IntPtr](($Y -shl 16) -bor ($X -band 0xFFFF))
[void][Clk]::PostMessage($h, 0x0200, [IntPtr]0, $l)
[void][Clk]::PostMessage($h, 0x0201, [IntPtr]1, $l)
[void][Clk]::PostMessage($h, 0x0202, [IntPtr]0, $l)
Start-Sleep -Milliseconds 600
"Clicked $Window at $X,$Y"
