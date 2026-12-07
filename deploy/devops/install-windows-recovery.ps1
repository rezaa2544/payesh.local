[CmdletBinding(SupportsShouldProcess=$true)]
param([switch]$RunNow)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:ProgramData 'PayeshDevOps'
if(-not(Test-Path $dir)){throw 'Install the protected DevOps directory first'}
$source=Join-Path $PSScriptRoot '..\..\tools\devops\offsite-restore.cjs'
if(-not(Test-Path $source)){throw 'Versioned recovery tool missing'}
if(-not $PSCmdlet.ShouldProcess('PayeshDevOps-RestoreDrill','Install weekly read-only offsite recovery drill')){return}
$file=Join-Path $dir 'offsite-restore.cjs';Copy-Item $source $file -Force
$node='C:\Program Files\nodejs\node.exe'
if(-not(Test-Path $node)){throw 'Existing Node runtime not found'}
$arguments='-NoProfile -NonInteractive -Command "$env:PAYESH_DEVOPS_REAL_RECOVERY=''1''; & '''+$node+''' --experimental-sqlite --disable-warning=ExperimentalWarning '''+$file+'''; exit $LASTEXITCODE"'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$principal=New-ScheduledTaskPrincipal -UserId SYSTEM -LogonType ServiceAccount -RunLevel Highest
$trigger=New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '03:00'
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'PayeshDevOps-RestoreDrill' -Action $action -Principal $principal -Trigger $trigger -Settings $settings -Description 'Read-only offsite download, authenticated decrypt, disposable SQLite restore; never writes production' -Force|Out-Null
if($RunNow){Start-ScheduledTask -TaskName 'PayeshDevOps-RestoreDrill'}
[pscustomobject]@{Task='PayeshDevOps-RestoreDrill';Weekly=$true;SourceDatabaseOpened=$false;ScriptSHA256=(Get-FileHash $file -Algorithm SHA256).Hash}|ConvertTo-Json -Compress
