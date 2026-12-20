<#
.SYNOPSIS
  Fill the Windows colour dialog the Cosmic Byte app opens (title 'Color') with exact Red, Green
  and Blue values and press OK. Research helper for the Orcus lighting work.
#>
param(
  [Parameter(Mandatory)][ValidateRange(0, 255)][int]$R,
  [Parameter(Mandatory)][ValidateRange(0, 255)][int]$G,
  [Parameter(Mandatory)][ValidateRange(0, 255)][int]$B,
  [string]$ProcessName = 'Gaming Mouse 3.0'
)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Dlg {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static string Text(IntPtr h) { var t = new StringBuilder(256); GetWindowText(h, t, 256); return t.ToString(); }
  public static string Cls(IntPtr h) { var t = new StringBuilder(256); GetClassName(h, t, 256); return t.ToString(); }
  public static IntPtr Find(uint pid, string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      if (p == pid && IsWindowVisible(h) && Text(h) == title) { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
  public static List<IntPtr> Children(IntPtr parent) {
    var list = new List<IntPtr>();
    EnumChildWindows(parent, (h, l) => { list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
}
'@
[void][Dlg]::SetProcessDPIAware()
$proc = Get-Process -Name $ProcessName | Select-Object -First 1
$dlg = [Dlg]::Find([uint32]$proc.Id, 'Color')
if ($dlg -eq [IntPtr]::Zero) { throw 'The colour dialog is not open' }
$kids = [Dlg]::Children($dlg)
# The Red, Green and Blue boxes are the right-hand column of edit boxes, top to bottom.
$edits = foreach ($k in $kids) {
  if ([Dlg]::Cls($k) -ne 'Edit') { continue }
  $rect = New-Object Dlg+RECT; [void][Dlg]::GetWindowRect($k, [ref]$rect)
  [pscustomobject]@{ H = $k; X = $rect.Left; Y = $rect.Top }
}
$maxX = ($edits | Measure-Object X -Maximum).Maximum
$rgb = @($edits | Where-Object { $_.X -eq $maxX } | Sort-Object Y)
if ($rgb.Count -ne 3) { throw "Expected 3 colour boxes, found $($rgb.Count)" }
$WM_SETTEXT = 0x000C; $BM_CLICK = 0x00F5
[void][Dlg]::SendMessage($rgb[0].H, $WM_SETTEXT, [IntPtr]0, "$R")
[void][Dlg]::SendMessage($rgb[1].H, $WM_SETTEXT, [IntPtr]0, "$G")
[void][Dlg]::SendMessage($rgb[2].H, $WM_SETTEXT, [IntPtr]0, "$B")
Start-Sleep -Milliseconds 300
$ok = $kids | Where-Object { [Dlg]::Cls($_) -eq 'Button' -and [Dlg]::Text($_) -eq 'OK' } | Select-Object -First 1
[void][Dlg]::SendMessage($ok, $BM_CLICK, [IntPtr]0, [IntPtr]0)
Start-Sleep -Milliseconds 500
"Colour set to $R,$G,$B"
