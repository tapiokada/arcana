// セット内の SVG 絵柄を JPEG に焼き込む（油彩調フィルターは重いので、実行時ではなくビルド時に描画する）
// 使い方: node tools/rasterize.js sets/starter sets/ruins
// 開発時のみ Playwright（Chromium）が必要。生成された JPEG はリポジトリに含めるので、遊ぶ人には不要。
const fs = require('fs');
const path = require('path');

const W = 600; // 300×220 の2倍で描画
const H = 440;

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch {
    console.error('playwright が見つかりません（npm i -D playwright && npx playwright install chromium）');
    process.exit(1);
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  for (const dirArg of process.argv.slice(2)) {
    const dir = path.resolve(dirArg);
    const setFile = path.join(dir, 'set.json');
    const set = JSON.parse(fs.readFileSync(setFile, 'utf8'));
    let n = 0;
    for (const card of set.cards) {
      if (!card.image || !card.image.endsWith('.svg')) continue;
      const svgPath = path.join(dir, card.image);
      const svg = fs.readFileSync(svgPath, 'utf8').replace('<svg ', `<svg width="${W}" height="${H}" `);
      await page.setContent(`<html><body style="margin:0;background:#000">${svg}</body></html>`);
      const out = card.image.replace(/\.svg$/, '.jpg');
      await page.screenshot({ path: path.join(dir, out), type: 'jpeg', quality: 84, clip: { x: 0, y: 0, width: W, height: H } });
      fs.unlinkSync(svgPath);
      card.image = out;
      n++;
    }
    fs.writeFileSync(setFile, JSON.stringify(set, null, 2));
    console.log(`${set.set.code}: ${n} 枚を JPEG 化`);
  }
  await browser.close();
})();
