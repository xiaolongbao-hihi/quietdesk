from pathlib import Path
import zipfile, shutil, json
root=Path(__file__).resolve().parents[1]
kind=root.name
archives=list(root.glob('*.zip'))
if len(archives)!=1: raise SystemExit('Expected one project archive')
archive=archives[0]
kind='quietdesk' if archive.name.startswith('Quiet') else 'shiju' if archive.name.startswith('Shiju') else 'mytreat'
with zipfile.ZipFile(archive) as z:
 for entry in z.infolist():
  if entry.is_dir():continue
  parts=entry.filename.split('/')[1:]
  if kind=='shiju':parts=[p.encode('cp437').decode('utf-8') if any(ord(c)>127 for c in p) else p for p in parts]
  rel=Path(*parts)
  if rel.is_absolute() or '..' in rel.parts or '.env'==rel.name or rel.suffix=='.sqlite3':raise SystemExit('Unexpected private/unsafe file')
  dest=root/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(z.read(entry))
  if dest.suffix in ('.command','.sh'):dest.chmod(0o755)
docs=root/'docs';docs.mkdir(exist_ok=True)
(docs/'.nojekyll').touch()
if kind=='quietdesk':
 for f in (root/'extension').iterdir():
  if f.is_file() and f.suffix in ('.html','.css','.js'):shutil.copy2(f,docs/f.name)
 shutil.copytree(root/'extension'/'icons',docs/'icons',dirs_exist_ok=True)
 html=(docs/'newtab.html').read_text()
 html=html.replace('<body>','<body><aside style="padding:10px;text-align:center;background:#e5eadd;color:#314535;font:14px system-ui">网页演示 · 示例书签与本机浏览器草稿 · Mac 日历需安装原生扩展。 <a href="https://github.com/xiaolongbao-hihi/quietdesk">查看源码与下载</a></aside>')
 (docs/'index.html').write_text(html)
elif kind=='mytreat':
 html=(root/'MyTreat_Demo.html').read_text()
 html=html.replace('<body>','<body><aside style="padding:10px;text-align:center;background:#f1e5fa;color:#55315e;font:14px system-ui">在线演示 · 邮件为模拟预览，不会发送真实邮件。 <a href="https://github.com/xiaolongbao-hihi/mytreat">查看源码与运行方法</a></aside>')
 (docs/'index.html').write_text(html)
else:
 shutil.copy2(root/'tools'/'shiju-demo.html',docs/'index.html')
print('Prepared',kind,'source and docs preview')
