set -e
P=/home/sandbox/.vault/mirsad-private-dashboard-passphrase-284519/password
cd /tmp/mc 2>/dev/null || { T=$(cat /home/sandbox/.vault/github-token-mersad-command-v2-6db2ac/password); git clone -q https://x-access-token:$T@github.com/elsayedabosama1-cmyk/mersad-command.git /tmp/mc; cd /tmp/mc; }
git checkout -q main; git pull -q --rebase
H=$(python3 -c "import sys;sys.path.insert(0,'/downloads/refresh');import enc,json,hashlib;print(hashlib.sha256(json.dumps(enc.build(),sort_keys=True).encode()).hexdigest())")
if [ -f data/enc.json ] && [ "$(cat /tmp/enc.hash.last 2>/dev/null)" = "$H" ]; then echo enc-unchanged; exit 0; fi
mkdir -p data; python3 /downloads/refresh/enc.py $P data/enc.json
git add data/enc.json
git -c user.name=mersad-bot -c user.email=bot@users.noreply.github.com commit -qm "Encrypted data update [skip ci]" && git push -q origin HEAD:main && echo enc-pushed && echo -n $H > /tmp/enc.hash.last
