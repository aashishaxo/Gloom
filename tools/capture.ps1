<#
.SYNOPSIS
  Record USB traffic from one device into captures\ for a fixed time.

.DESCRIPTION
  Uses USBPcap, which only listens: nothing is sent to the device.
  List the devices on a capture point (hub) first:
    & "$env:APPDATA\Wireshark\extcap\USBPcapCMD.exe" --extcap-interface \\.\USBPcap1 --extcap-config
  Device addresses can change after a replug, so check them before each session.
  Captures can contain keystrokes from a recorded keyboard: they stay in captures\, which git ignores.

.EXAMPLE
  .\tools\capture.ps1 -Hub 1 -Device 1 -Name orcus-brightness -Seconds 120
#>
param(
  [Parameter(Mandatory)][ValidateRange(1, 9)][int]$Hub,
  [Parameter(Mandatory)][ValidateRange(1, 127)][int]$Device,
  [Parameter(Mandatory)][ValidatePattern('^[\w-]+$')][string]$Name,
  [ValidateRange(5, 600)][int]$Seconds = 120
)
$ErrorActionPreference = 'Stop'

$usbpcap = Join-Path $env:APPDATA 'Wireshark\extcap\USBPcapCMD.exe'
$dir = Join-Path $PSScriptRoot '..\captures'
New-Item -ItemType Directory -Force $dir | Out-Null
$out = Join-Path (Resolve-Path $dir) "$Name.pcap"
if (Test-Path $out) { throw "$out already exists; pick another name." }

$usbArgs = @('-d', "\\.\USBPcap$Hub", '--devices', "$Device", '--inject-descriptors', '-o', $out)
$p = Start-Process -FilePath $usbpcap -ArgumentList $usbArgs -PassThru -WindowStyle Hidden
"Recording USBPcap$Hub device $Device for $Seconds s, started $(Get-Date -Format 'HH:mm:ss')"
Start-Sleep -Seconds $Seconds
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
Start-Sleep -Milliseconds 500
"Stopped $(Get-Date -Format 'HH:mm:ss'): $out ($((Get-Item $out).Length) bytes)"
