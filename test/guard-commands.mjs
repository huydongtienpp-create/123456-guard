// Chặn xóa đệ quy theo đường vòng (find -delete, rimraf, PowerShell, rd /s, mã một dòng), không chặn dọn thư mục build.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const g = await import(pathToFileURL(path.resolve('dist/guard.mjs')).href);
const cfg = g.loadConfig(path.resolve('test'));
const BLOCK = ['rm -rf src', 'rm -r src', 'rm --recursive --force app', '\\rm -rf .', 'sudo rm -rf ~/project', 'cd x && rm -rf ../data',
  'find . -name "*.ts" -delete', 'find src -type f -exec rm -f {} +', 'ls | xargs rm -rf', 'npx rimraf src',
  'Remove-Item -Recurse -Force *', 'rd /s /q src', 'del /s /q *.*',
  'python3 -c "import shutil; shutil.rmtree(\'src\')"', 'node -e "require(\'fs\').rmSync(\'app\', {recursive:true, force:true})"',
  'echo cm0gLXJmIH4= | base64 -d | sh', 'dd if=/dev/zero of=/dev/sda bs=1M', 'mkfs.ext4 /dev/sdb1'];
const ALLOW = ['rm -rf node_modules', 'rm -rf .next dist', 'rm file.txt', 'rm -f old.log', 'find node_modules -name "*.md" -delete', 'npx rimraf dist',
  'find . -name "*.ts"', 'Remove-Item dist -Recurse -Force', 'rd /s /q node_modules', 'python3 -c "import shutil; shutil.rmtree(\'dist\')"',
  'node -e "console.log(1)"', 'git rm -r --cached .env', 'npm run build', 'grep -r "rm -rf" docs'];

test('chặn xóa đệ quy theo đường vòng', () => {
  for (const c of BLOCK) assert.ok(g.checkCommand(c, cfg).length, 'phải chặn: ' + c);
});
test('không chặn dọn thư mục build và lệnh thường', () => {
  for (const c of ALLOW) assert.deepEqual(g.checkCommand(c, cfg), [], 'không được chặn: ' + c);
});
