<#
.SYNOPSIS
  Save a picture of the Cosmic Byte app's window, optionally after clicking a point inside it.

.DESCRIPTION
  Research helper for the Orcus lighting work. The click is posted to the window as a message
  (the real pointer does not move); coordinates are inside the window, as in the app's
  skins\1_INI_EN\skin_*.ini files. The picture is taken with PrintWindow, so other windows on
  top do not matter.

.EXAMPLE
  .\tools\window_shot.ps1 -Out captures\shot.png -ClickX 922 -ClickY 90
#>
param(
  [Parameter(Mandatory)][string]$Out,
  [int]$ClickX = -1,
  [int]$ClickY = -1,
  [string]$ProcessName = 'Gaming Mouse 3.0'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][Win]::SetProcessDPIAware()  # real window size on a scaled display
$proc = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $proc -or $proc.MainWindowHandle -eq [IntPtr]::Zero) { throw "The app ($ProcessName) has no window open" }
$h = $proc.MainWindowHandle
if ($ClickX -ge 0) {
  $l = [IntPtr](($ClickY -shl 16) -bor ($ClickX -band 0xFFFF))
  [void][Win]::PostMessage($h, 0x0200, [IntPtr]0, $l)   # WM_MOUSEMOVE
  [void][Win]::PostMessage($h, 0x0201, [IntPtr]1, $l)   # WM_LBUTTONDOWN
  [void][Win]::PostMessage($h, 0x0202, [IntPtr]0, $l)   # WM_LBUTTONUP
  Start-Sleep -Milliseconds 800
}
$r = New-Object Win+RECT
[void][Win]::GetWindowRect($h, [ref]$r)
$bmp = New-Object System.Drawing.Bitmap ($r.Right - $r.Left), ($r.Bottom - $r.Top)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$dc = $g.GetHdc()
[void][Win]::PrintWindow($h, $dc, 2)
$g.ReleaseHdc($dc)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
"Saved $Out ($($bmp.Width)x$($bmp.Height))"
