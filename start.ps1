param([switch]$LocalLLM, [switch]$Rebuild, [int]$Port = 8078)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
function Invoke-TraceStep {
    param([string]$File, [string[]]$Arguments)
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Failed to run $File ($LASTEXITCODE)" }
}
$py = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if ($Rebuild -or !(Test-Path $py)) {
    Invoke-TraceStep uv @('sync','--frozen','--python','3.13')
}
Invoke-TraceStep $py @('scripts/fetch_encoder.py')
if ($Rebuild -or !(Test-Path 'web/dist/index.html')) {
    Invoke-TraceStep npm.cmd @('--prefix','web','ci','--no-fund','--no-audit')
    Invoke-TraceStep npm.cmd @('--prefix','web','run','build')
}
$worker = $null
try {
    if ($LocalLLM) {
        Invoke-TraceStep $py @('scripts/local_llm.py','--download-only')
        $exe = Get-ChildItem -LiteralPath 'models/chat/bin' -Filter 'llama-server.exe' -Recurse | Select-Object -First 1
        $worker = Start-Process -FilePath $exe.FullName -WindowStyle Hidden -PassThru -ArgumentList @('-m','models/chat/qwen2.5-1.5b-instruct-q4_k_m.gguf','--alias','qwen-local','--host','127.0.0.1','--port','18081','-c','4096','-t','6','-np','1')
        $ready = $false
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            Start-Sleep -Milliseconds 500
            if ($worker.HasExited) { throw 'Local model failed to start. Check port 18081.' }
            try {
                $ready = (Invoke-RestMethod -Uri 'http://127.0.0.1:18081/health' -TimeoutSec 2).status -eq 'ok'
                if ($ready) { break }
            } catch { }
        }
        if (!$ready) { throw 'Local model startup timed out.' }
        $env:LLM_BASE_URL = 'http://127.0.0.1:18081/v1'
        $env:LLM_MODEL = 'qwen-local'
    }
    Write-Host "TraceOps: http://127.0.0.1:$Port"
    Invoke-TraceStep $py @('-m','uvicorn','traceops.api:app','--host','127.0.0.1','--port',"$Port")
} finally {
    if ($worker -and !$worker.HasExited) { Stop-Process -Id $worker.Id }
}
