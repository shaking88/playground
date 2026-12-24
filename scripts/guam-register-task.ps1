# 괌 항공권 감시를 Windows 작업 스케줄러에 등록한다.
# 하루 한 번(09:30) 돌고, 스크립트(guam-check.ts) 안에서 0~20분 무작위로 더 늦춘다.
# 관리자 권한 없이 현재 사용자 작업으로 등록된다.
#
# 이 파일은 반드시 UTF-8(BOM 포함)으로 저장돼 있어야 한다 — BOM 없이 저장하면
# PowerShell 5.1 이 한국어 주석을 시스템 코드페이지(CP949)로 잘못 읽어서 바로
# 아래의 $npm 할당이 빈 값이 되고, Register-ScheduledTask 가 "Execute 인자가
# 비어 있다"며 실패한다(실제로 겪음). 에디터나 포맷터가 BOM 을 지우지 않는지
# 저장할 때마다 확인할 것.

$repo = "C:\Users\sh.kim\playground"
$taskName = "guam-watch"

# npm.cmd 를 직접 부른다. PowerShell 에서 npm 은 별칭이라 스케줄러가 못 찾는다
$npm = (Get-Command npm.cmd).Source

$action = New-ScheduledTaskAction -Execute $npm -Argument "run guam:check" -WorkingDirectory $repo

# 하루 한 번(09:30). 스크립트 안의 0~20분 무작위 지연 때문에 실제 조회 시각은 매번 다르다.
# 트리거는 하나만 둔다 — 하루 한 번만 돌기로 한 결정(once-daily)에 맞춘다.
$trigger = New-ScheduledTaskTrigger -Daily -At 09:30

# PC 가 꺼져 있어 놓친 회차는 켜진 뒤에 한 번 돈다.
# 실행이 1시간 넘게 걸리면 끊는다 — 브라우저가 멈춰 매달리는 걸 막는다.
# 배터리로 돌 때도 멈추거나 시작을 거부하지 않는다 — 노트북이면 흔한 상태라 막히면 안 된다.
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew `
  -DontStopIfGoingOnBatteries `
  -AllowStartIfOnBatteries

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "인천-괌 왕복 직항(및 편도 2장 조합) 최저가를 하루 한 번 조회해 역대 최저가 갱신 시 메일 발송" `
  -Force

Write-Output "등록했습니다. 확인: Get-ScheduledTask -TaskName $taskName"
Write-Output "지금 한 번 돌려보기: Start-ScheduledTask -TaskName $taskName"
