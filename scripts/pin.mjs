// ใช้ q4 เพราะไฟล์ int8/uint8 ของโมเดลนี้ให้ผลเพี้ยน (หอมใหญ่ -> ฟักทอง)
// สร้างรายการไฟล์โมเดลที่ล็อกรุ่นและ checksum (รันเฉพาะตอนเปลี่ยนโมเดล)
import fs from 'node:fs';
const want = [
  ['onnx-community/siglip2-base-patch16-224-ONNX', 'onnx/vision_model_q4.onnx', 'siglip.onnx'],
  ['PaddlePaddle/PP-OCRv5_mobile_det_onnx', 'inference.onnx', 'det.onnx'],
  ['PaddlePaddle/th_PP-OCRv5_mobile_rec_onnx', 'inference.onnx', 'rec.onnx'],
  ['PaddlePaddle/th_PP-OCRv5_mobile_rec_onnx', 'inference.yml', 'rec.yml'],
];
const out = [];
for (const [repo, file, as] of want) {
  const m = await (await fetch(`https://huggingface.co/api/models/${repo}?blobs=true`)).json();
  const f = m.siblings.find(s => s.rfilename === file);
  if (!f) throw new Error(`${repo}: no ${file}; has ${m.siblings.map(s => s.rfilename)}`);
  out.push({ as, url: `https://huggingface.co/${repo}/resolve/${m.sha}/${file}`, size: f.size, sha256: f.lfs?.sha256 ?? null, license: m.cardData?.license });
}
fs.writeFileSync(new URL('models.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(out);
