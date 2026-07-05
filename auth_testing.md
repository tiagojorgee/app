# Auth Testing Playbook (Emergent Google Auth)

Follow the playbook returned by the Emergent Auth integration expert. Key steps:
1. Create test user + session via MongoDB directly
2. Set session_token cookie in browser
3. Verify /api/auth/me returns the user
4. Verify per-user library returns only tasks owned by user

Test identities:
- Any real Google account works for prod flow.
- For automated tests, seed a session:
```
mongosh --eval "
use('test_database');
var uid = 'test-' + Date.now();
db.users.insertOne({user_id: uid, email: 't@e.com', name: 'T', picture: '', created_at: new Date()});
db.user_sessions.insertOne({user_id: uid, session_token: 'ts_' + Date.now(), expires_at: new Date(Date.now()+7*24*3600*1000)});
"
```
