# Installs only the dedicated read-only monitor. Does not modify service/backup tasks or application data.
# Run from an elevated Windows PowerShell. Supports -WhatIf for a no-write preview.
[CmdletBinding(SupportsShouldProcess=$true,ConfirmImpact='Medium')]
param([switch]$RunNow)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator access required for the separate SYSTEM health task'}
$source=Join-Path $PSScriptRoot 'windows-health.ps1'
if(-not(Test-Path $source -PathType Leaf)){throw 'Health script missing'}
$directory=Join-Path $env:ProgramData 'PayeshDevOps'
if(-not $PSCmdlet.ShouldProcess($directory,'Install dedicated read-only health task every 15 minutes')){return}
if((Test-Path $directory) -and (Get-Item $directory).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Refusing a redirected operations directory'}
New-Item -ItemType Directory -Path $directory -Force|Out-Null
& icacls.exe $directory /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'|Out-Null
if($LASTEXITCODE -ne 0){throw 'Could not protect operations directory'}
$file=Join-Path $directory 'windows-health.ps1'
if(Test-Path $file){Copy-Item $file (Join-Path $directory 'windows-health.previous.ps1') -Force}
if([IO.Path]::GetFullPath($source) -ne [IO.Path]::GetFullPath($file)){Copy-Item $source $file -Force}
if(-not[Diagnostics.EventLog]::SourceExists('PayeshDevOps')){New-EventLog -LogName Application -Source 'PayeshDevOps'}
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$file+'"')
$system=New-ScheduledTaskPrincipal -UserId SYSTEM -LogonType ServiceAccount -RunLevel Highest
$triggers=@((New-ScheduledTaskTrigger -AtStartup),(New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)))
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'PayeshDevOps-Health' -Action $action -Principal $system -Trigger $triggers -Settings $settings -Description 'Read-only Payesh health; no production data mutation or deployment' -Force|Out-Null
if($RunNow){Start-ScheduledTask -TaskName 'PayeshDevOps-Health'}
[pscustomobject]@{Task='PayeshDevOps-Health';IntervalMinutes=15;ScriptSHA256=(Get-FileHash $file -Algorithm SHA256).Hash;ExistingServiceTasksChanged=$false;ExistingApplicationsStopped=$false}|ConvertTo-Json -Compress
