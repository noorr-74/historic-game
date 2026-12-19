// رفع اللعبة على Vercel (https://historic-game.vercel.app): بناء، وبعدين رفع فولدر dist.
// التشغيل: npm run deploy
// محتاج تسجيل دخول Vercel مرة واحدة على الجهاز (npx vercel login) وملف .vercel/project.json (مش في git).
import { execSync } from 'node:child_process'
import { cpSync, existsSync } from 'node:fs'

if (!existsSync('.vercel/project.json')) throw new Error('.vercel/project.json مش موجود: اربط المشروع بـ npx vercel link')
if (!existsSync('.env.local')) throw new Error('.env.local مش موجود: اللعبة هتترفع من غير السيرفر')
execSync('npm run build', { stdio: 'inherit' })
cpSync('.vercel', 'dist/.vercel', { recursive: true })
execSync('npx --yes vercel@latest deploy --prod --yes', { cwd: 'dist', stdio: 'inherit' })
