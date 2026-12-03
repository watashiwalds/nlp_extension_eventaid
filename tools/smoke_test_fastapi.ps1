$ErrorActionPreference = "Stop"
$root = "D:\Ky1Nam5\XuLyNNTN\nlp_extension_eventaid"
$apiDir = "$root\ml_hasevent_filter\handover_api_code"
$weightsPath = "$apiDir\models\phobert_schedule_classifier_final\model.safetensors"
$pythonExe = "D:\Ky1Nam5\XuLyNNTN\.venv\Scripts\python.exe"
$outLog = "$root\scratch\dot_a\test_logs\uvicorn_stdout.log"
$errLog = "$root\scratch\dot_a\test_logs\uvicorn_stderr.log"
$jsonReport = "$root\scratch\dot_a\test_logs\smoke_test_report.json"

# Làm sạch log của các lần chạy trước để đảm bảo bàn giao đồng bộ một lần chạy duy nhất
if (Test-Path $outLog) { Remove-Item $outLog -Force }
if (Test-Path $errLog) { Remove-Item $errLog -Force }
if (Test-Path $jsonReport) { Remove-Item $jsonReport -Force }

Write-Host "============================================================"
Write-Host "SMOKE TEST DỊCH VỤ SỐNG FASTAPI PHOBERT — EVENTAID ĐỢT A"
Write-Host "============================================================"

# 1. Tính mã băm tệp trọng số runtime
Write-Host "1. Tính mã băm SHA-256 tệp trọng số runtime..."
$hashResult = Get-FileHash -Path $weightsPath -Algorithm SHA256
$weightsSha256 = $hashResult.Hash.ToLower()
Write-Host "   Tệp: $weightsPath"
Write-Host "   SHA-256 runtime: $weightsSha256"

# 2. Đọc cấu hình hiệu lực
Write-Host "`n2. Cấu hình hiệu lực (model_config.json):"
$cfgText = Get-Content "$apiDir\model_config.json" -Raw
Write-Host $cfgText

# 3. Khởi động tiến trình Uvicorn
Write-Host "`n3. Khởi động FastAPI server trên 127.0.0.1:8081..."
$proc = Start-Process -FilePath $pythonExe -ArgumentList "-m uvicorn app:app --host 127.0.0.1 --port 8081" -WorkingDirectory $apiDir -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
$launcherPid = $proc.Id
Write-Host "   PID tiến trình khởi chạy (launcher PID): $launcherPid"

$reportData = @{
    timestamp = (Get-Date).ToString("yyyy-MM-ddTHH:mm:sszzz")
    weights_path = $weightsPath
    weights_sha256 = $weightsSha256
    port = 8081
    launcher_pid = $launcherPid
    uvicorn_pid = $null
    pid_note = $null
    health_test = $null
    analyze_schedule_test = $null
    analyze_courtesy_test = $null
    stop_method = $null
    process_exited_verified = $false
}

try {
    Write-Host "   Chờ nạp mô hình PhoBERT vào bộ nhớ (polling tối đa 45s)..."
    $healthBody = $null
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 1
        try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:8081/health" -Method Get -TimeoutSec 2 -ErrorAction Stop
            if ($h.status -eq "ok") {
                $healthBody = $h
                break
            }
        } catch {
            # Tiếp tục chờ nạp mô hình
        }
    }

    if (-not $healthBody) {
        throw "Server không sẵn sàng sau 45 giây nạp mô hình!"
    }

    # Đọc PID Uvicorn từ log stderr nếu Uvicorn ghi nhận tiến trình phục vụ
    Start-Sleep -Milliseconds 500
    $uvicornPid = $null
    if (Test-Path $errLog) {
        $errContent = Get-Content $errLog -Raw
        if ($errContent -match "Started server process \[(\d+)\]") {
            $uvicornPid = [int]$matches[1]
        }
    }
    if (-not $uvicornPid) {
        $uvicornPid = $launcherPid
    }
    $reportData.uvicorn_pid = $uvicornPid
    if ($launcherPid -eq $uvicornPid) {
        $reportData.pid_note = "PID khởi chạy và PID Uvicorn trùng khớp ($launcherPid)"
    } else {
        $reportData.pid_note = "PID khởi chạy ($launcherPid) khác PID Uvicorn server ($uvicornPid)"
    }
    Write-Host "   PID Uvicorn phục vụ: $uvicornPid ($($reportData.pid_note))"

    # 4. Kiểm tra GET /health
    Write-Host "`n4. Kiểm tra GET /health:"
    Write-Host "   Status Code: 200"
    Write-Host "   Response Body: $($healthBody | ConvertTo-Json -Depth 5)"
    $reportData.health_test = @{
        status_code = 200
        body = $healthBody
    }

    # 5. Kiểm tra POST /analyze (Câu lịch có tiền tố cảm ơn)
    Write-Host "`n5. Kiểm tra POST /analyze (Lịch có tiền tố cảm ơn):"
    $bodySchedule = @{ text = "Cảm ơn mọi người, cuộc họp chuyển sang 14:00 thứ Sáu." } | ConvertTo-Json -Compress
    $bytesSchedule = [System.Text.Encoding]::UTF8.GetBytes($bodySchedule)
    $schedBody = Invoke-RestMethod -Uri "http://127.0.0.1:8081/analyze" -Method Post -Body $bytesSchedule -ContentType "application/json; charset=utf-8"
    Write-Host "   Status Code: 200"
    Write-Host "   Response Body: $($schedBody | ConvertTo-Json -Depth 5)"
    $reportData.analyze_schedule_test = @{
        status_code = 200
        body = $schedBody
    }

    # 6. Kiểm tra POST /analyze (Thuần xã giao)
    Write-Host "`n6. Kiểm tra POST /analyze (Thuần xã giao):"
    $bodyCourtesy = @{ text = "Cảm ơn mọi người. Thanks." } | ConvertTo-Json -Compress
    $bytesCourtesy = [System.Text.Encoding]::UTF8.GetBytes($bodyCourtesy)
    $courtBody = Invoke-RestMethod -Uri "http://127.0.0.1:8081/analyze" -Method Post -Body $bytesCourtesy -ContentType "application/json; charset=utf-8"
    Write-Host "   Status Code: 200"
    Write-Host "   Response Body: $($courtBody | ConvertTo-Json -Depth 5)"
    $reportData.analyze_courtesy_test = @{
        status_code = 200
        body = $courtBody
    }

    Write-Host "`nSMOKE TEST HOÀN THÀNH XUẤT SẮC!"
}
finally {
    Write-Host "`n7. Dừng tiến trình server (dừng cưỡng bức)..."
    $reportData.stop_method = "dừng cưỡng bức (Stop-Process -Force)"
    
    # Thực hiện dừng cưỡng bức launcher PID và uvicorn PID nếu tồn tại
    Stop-Process -Id $launcherPid -Force -ErrorAction SilentlyContinue
    if ($uvicornPid -and ($uvicornPid -ne $launcherPid)) {
        Stop-Process -Id $uvicornPid -Force -ErrorAction SilentlyContinue
    }
    
    # Chờ 1 giây và xác nhận tiến trình đã thoát
    Start-Sleep -Seconds 1
    $procCheckLauncher = Get-Process -Id $launcherPid -ErrorAction SilentlyContinue
    $procCheckUvicorn = if ($uvicornPid -and ($uvicornPid -ne $launcherPid)) { Get-Process -Id $uvicornPid -ErrorAction SilentlyContinue } else { $null }
    
    $isExited = (-not $procCheckLauncher) -and (-not $procCheckUvicorn)
    $reportData.process_exited_verified = $isExited
    
    if ($isExited) {
        Write-Host "   Đã dừng cưỡng bức (Stop-Process -Force). Xác nhận tiến trình đã thoát hoàn toàn khỏi hệ thống."
    } else {
        Write-Host "   Cảnh báo: Tiến trình chưa thoát hoàn toàn!"
    }
}

# 8. Lưu báo cáo nghiệm thu smoke test
$reportData | ConvertTo-Json -Depth 6 | Set-Content $jsonReport -Encoding UTF8
Write-Host "Đã xuất báo cáo smoke test JSON tại: $jsonReport"

