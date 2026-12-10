import json,os,base64,sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes
R='/downloads/pagedata/current'; L=lambda f:json.load(open(R+'/'+f))
def build(pages_json='/downloads/mersad/src/pages.json'):
    d=json.load(open(pages_json))
    for p in d['pages']:
        try:
            ins=L('insights/%s.json'%p['key'])['last_28_days']
            p['series']={'eng':[x['value'] for x in ins.get('page_post_engagements',[])],'follows':[x['value'] for x in ins.get('page_daily_follows',[])]}
        except Exception: pass
        p.pop('comments_stored',None)
    return d
def encrypt(obj,passphrase,iters=600000):
    salt=os.urandom(16); iv=os.urandom(12)
    k=PBKDF2HMAC(hashes.SHA256(),32,salt,iters).derive(passphrase.encode())
    ct=AESGCM(k).encrypt(iv,json.dumps(obj,ensure_ascii=False).encode(),None)
    b=lambda x:base64.b64encode(x).decode()
    return {'v':1,'iter':iters,'salt':b(salt),'iv':b(iv),'ct':b(ct)}
if __name__=='__main__':
    pw=open(sys.argv[1]).read().strip()
    json.dump(encrypt(build(),pw),open(sys.argv[2],'w'))
