$ErrorActionPreference = 'Stop'
$checkout = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$folder = Join-Path $env:LOCALAPPDATA 'IAmikoBrowserUpdater'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$script = Join-Path $folder 'update-local.ps1'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'update-local.ps1') -Destination $script
$arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -File `"$script`" -Checkout `"$checkout`""
$action = New-ScheduledTaskAction -Execute (Get-Command pwsh.exe).Source -Argument $arguments -WorkingDirectory $folder
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 3)
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'IAmiko Browser - GitHub Releases' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force
