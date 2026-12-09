import * as fs from 'fs';
import * as path from 'path';

const projectRoot = path.resolve(__dirname, '..');
const docsDir = path.join(projectRoot, 'docs');
const clientPublicDir = path.join(projectRoot, 'packages', 'client', 'public');

const championsDest = path.join(clientPublicDir, 'champion_icons');
const kikichaSpellsDest = path.join(clientPublicDir, 'spell_icons', 'kikicha');

fs.mkdirSync(championsDest, { recursive: true });
fs.mkdirSync(kikichaSpellsDest, { recursive: true });

// Copy champion icons
const champions = ['kikicha', 'borealis', 'ignatius', 'lily', 'mila', 'rayn'];
for (const champ of champions) {
  const srcPng = path.join(docsDir, champ, `${champ}.png`);
  if (fs.existsSync(srcPng)) {
    fs.copyFileSync(srcPng, path.join(championsDest, `${champ}.png`));
    console.log(`Copied ${champ}.png to champion_icons/`);
  }
  const srcJpg = path.join(docsDir, champ, `${champ}.jpg`);
  if (fs.existsSync(srcJpg)) {
    fs.copyFileSync(srcJpg, path.join(championsDest, `${champ}.jpg`));
    console.log(`Copied ${champ}.jpg to champion_icons/`);
    // Ensure .png exists for easy URL usage
    if (!fs.existsSync(path.join(championsDest, `${champ}.png`))) {
      fs.copyFileSync(srcJpg, path.join(championsDest, `${champ}.png`));
      console.log(`Created ${champ}.png from jpg`);
    }
  }
}

// Copy Kikicha spell icons
const spellFiles = ['p.jpg', 'q.png', 'w.png', 'e.png', 'r.png'];
for (const file of spellFiles) {
  const src = path.join(docsDir, 'kikicha', file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(kikichaSpellsDest, file));
    console.log(`Copied ${file} to spell_icons/kikicha/`);
    if (file === 'p.jpg') {
      fs.copyFileSync(src, path.join(kikichaSpellsDest, 'p.png'));
    }
  }
}

console.log('Asset copying complete.');
