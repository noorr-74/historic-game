# يولّد رأسًا ثلاثي الأبعاد من أربع صور (أمام، خلف، يمين، يسار) عبر Hunyuan3D-2mv على Hugging Face.
# الاستخدام:  powershell -File run-head.ps1 teacher   (أو ali)
# يطلب التوكن بشكل مخفي (لا يظهر على الشاشة)، ويمسحه من الذاكرة بعد التشغيل ولا يكتبه في أي ملف.
param([string]$who = 'teacher')

$m = Join-Path $PSScriptRoot '..\..\design\proposals\models'
$m = (Resolve-Path $m).Path
$views = @{ front = "$who-head-front.png"; back = "$who-head-back.png"; left = "$who-head-left.png"; right = "$who-head-right.png" }
foreach ($k in $views.Keys) {
  if (-not (Test-Path (Join-Path $m $views[$k]))) { Write-Host "ملف ناقص: $($views[$k])"; exit 1 }
}

$secure = Read-Host 'الصق توكن Hugging Face ثم Enter (لن يظهر على الشاشة)' -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$env:HF_TOKEN = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
if (-not $env:HF_TOKEN.StartsWith('hf_')) {
  Write-Host 'هذا لا يبدو توكن Hugging Face (يجب أن يبدأ بـ hf_). أوقفت التشغيل.'
  Remove-Item Env:HF_TOKEN -ErrorAction SilentlyContinue
  exit 1
}

$env:HY_SET = 'octree_resolution=448,steps=12'
try {
  Push-Location $PSScriptRoot
  node gradio-hunyuan.mjs https://tencent-hunyuan3d-2mv.hf.space shape_generation (Join-Path $m "$who-head-out") `
    "mv_image_front=$(Join-Path $m $views.front)" "mv_image_back=$(Join-Path $m $views.back)" `
    "mv_image_left=$(Join-Path $m $views.left)" "mv_image_right=$(Join-Path $m $views.right)"
} finally {
  Pop-Location
  Remove-Item Env:HF_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:HY_SET -ErrorAction SilentlyContinue
}
