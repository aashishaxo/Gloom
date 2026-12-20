<#
.SYNOPSIS
  Close (as Cancel) every open window of the Cosmic Byte app with the given title, innermost
  first. Research helper; used to dismiss leftover colour dialogs.
#>
param([string]$Title = 'Color', [string]$ProcessName = 'Gaming Mouse 3.0')
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Cls2 {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static List<IntPtr> All(uint pid, string title) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      if (p == pid && IsWindowVisible(h) && t.ToString() == title) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
}
'@
$proc = Get-Process -Name $ProcessName | Select-Object -First 1
for ($i = 0; $i -lt 20; $i++) {
  $open = [Cls2]::All([uint32]$proc.Id, $Title)
  if ($open.Count -eq 0) { "No '$Title' windows open"; break }
  [void][Cls2]::PostMessage($open[0], 0x0010, [IntPtr]0, [IntPtr]0)  # WM_CLOSE = Cancel
  Start-Sleep -Milliseconds 500
}
