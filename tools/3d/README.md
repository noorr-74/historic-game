# أدوات الموديلات ثلاثية الأبعاد (خارج بناء اللعبة)

التثبيت مرة واحدة: `cd tools/3d` ثم `npm install`.

1. **توليد الشكل من صور** (خدمة Hunyuan3D-2.1 المجانية على Hugging Face، لا تحتاج حسابًا):
   `node gradio-hunyuan.mjs https://tencent-hunyuan3d-2-1.hf.space shape_generation out-dir image=front.png`
   النسخة متعددة الزوايا: العنوان `https://tencent-hunyuan3d-2mv.hf.space` والمفاتيح `mv_image_front= mv_image_back= mv_image_left=`.
   الناتج شكل أبيض بلا ألوان (الخدمة لا تعطي الخامات بلا حساب مدفوع).
2. **تبسيط الشبكة**: `node simplify.mjs in.glb out.glb 35000` (من حوالي 213 ألف مثلث إلى 35 ألفًا).
3. **تلوين بالإسقاط**: `node bake-color.mjs in.glb out.glb front.png back.png` (خلفية الصورة يجب أن تكون لونًا موحدًا).
4. **الهيكل والحركة**: Mixamo (يتطلب OBJ أو FBX ووقفة A-pose بيدين ظاهرتين).

الصور المرسلة للخدمة الخارجية هي صور التصميم المعتمدة فقط.

## توليد اليد (14 ديسمبر)
نفس gradio-hunyuan.mjs بصورتين فقط: mv_image_front=teacher-hand-front.png و mv_image_back=teacher-hand-back.png، والخرج في design/proposals/models/teacher-hand-out (مُتجاهَل في git).
