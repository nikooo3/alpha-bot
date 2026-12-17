Set-Location "C:\Users\nicol\Downloads\alpha-bot\alpha-bot"
$proc = $null
while ($true) {
  git fetch origin main 2>$null
  $cambio = (git rev-parse HEAD) -ne (git rev-parse origin/main)
  if ($cambio -or -not $proc -or $proc.HasExited) {
    if ($proc -and -not $proc.HasExited) { taskkill /PID $proc.Id /T /F | Out-Null }
    if ($cambio) {
      $antes = git rev-parse HEAD
      git pull origin main
      if ((git diff --name-only $antes HEAD) -match "package(-lock)?\.json") { npm install }
    }
    $proc = Start-Process cmd -ArgumentList "/c npm start >> bot.log 2>&1" -PassThru -WindowStyle Hidden
  }
  Start-Sleep -Seconds 10
}