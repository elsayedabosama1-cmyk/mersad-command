set -e
[ -s /tmp/videos.json ] || { echo no-videos; exit 0; }
cd /tmp/mc 2>/dev/null || { T=$(cat /home/sandbox/.vault/github-token-mersad-command-v2-6db2ac/password); git clone -q https://x-access-token:$T@github.com/elsayedabosama1-cmyk/mersad-command.git /tmp/mc; cd /tmp/mc; }
git checkout -q main; git pull -q --rebase
mkdir -p data; cp /tmp/videos.json data/videos.json
git add data/videos.json
if git diff --cached --quiet; then echo vids-unchanged; else git -c user.name=mersad-bot -c user.email=bot@users.noreply.github.com commit -qm "Videos feed update [skip ci]" && git push -q origin HEAD:main && echo vids-pushed; fi
