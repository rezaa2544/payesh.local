[CmdletBinding(SupportsShouldProcess=$true)]
param([Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{40}$')][string]$SourceSHA,[Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ArchiveSHA256,[switch]$Upgrade)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ops=Join-Path $env:ProgramData 'PayeshDevOps';$base=Join-Path $ops 'staging';$source=Join-Path $base ('releases\'+$SourceSHA)
$archive=Join-Path $ops 'staging-transfer\source.tar.gz'
if((Get-FileHash $archive -Algorithm SHA256).Hash.ToLower() -ne $ArchiveSHA256){throw 'Source archive hash mismatch'}
if(-not $PSCmdlet.ShouldProcess('PayeshDevOps-Staging','Install isolated loopback-only synthetic staging')){return}
if(Get-ScheduledTask -TaskName 'PayeshDevOps-Staging' -ErrorAction SilentlyContinue){if(-not $Upgrade){throw 'Existing staging needs explicit -Upgrade'};Stop-ScheduledTask -TaskName 'PayeshDevOps-Staging';if(Test-Path (Join-Path $base 'deployment.json')){Copy-Item (Join-Path $base 'deployment.json') (Join-Path $base 'deployment.previous.json') -Force}}
New-Item -ItemType Directory -Path $source -Force|Out-Null
& tar.exe -xzf $archive -C $source;if($LASTEXITCODE -ne 0){throw 'Source archive extraction failed'}
$launcher=Join-Path $base 'start-staging.cjs';Copy-Item (Join-Path $PSScriptRoot 'start-staging.cjs') $launcher -Force
Copy-Item (Join-Path $PSScriptRoot 'staging-acceptance.cjs') (Join-Path $base 'staging-acceptance.cjs') -Force
$action=New-ScheduledTaskAction -Execute 'C:\Program Files\nodejs\node.exe' -Argument ('--experimental-sqlite --disable-warning=ExperimentalWarning "'+$launcher+'" "'+$source+'"') -WorkingDirectory $source
$principal=New-ScheduledTaskPrincipal -UserId SYSTEM -LogonType ServiceAccount -RunLevel Highest
$trigger=New-ScheduledTaskTrigger -AtStartup
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'PayeshDevOps-Staging' -Action $action -Principal $principal -Trigger $trigger -Settings $settings -Description 'Loopback-only synthetic staging, isolated data, no production credentials or discovery' -Force|Out-Null
@{sourceSHA=$SourceSHA;archiveSHA256=$ArchiveSHA256;host='127.0.0.1';port=19737;syntheticOnly=$true}|ConvertTo-Json|Set-Content (Join-Path $base 'deployment.json') -Encoding UTF8
Start-ScheduledTask -TaskName 'PayeshDevOps-Staging'
'ISOLATED-STAGING-INSTALLED'
