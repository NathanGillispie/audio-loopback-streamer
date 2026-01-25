import crypto from "crypto"
import sessions from "./sessions.js"

export function sessionMiddleware(req, res, next) {
  let sid = req.cookies.sid;
  const hadSid = !!sid;
  const sessionExists = sid && sessions.has(sid);
  
  if (!sid || !sessions.has(sid)) {
    // Create new session ID
    sid = crypto.randomUUID();

    sessions.set(sid, {
      lastPlacement: 0,
      createdAt: Date.now()
    });

    console.log(`\n=== New Session Created ===`);
    console.log('Session ID:', sid);
    console.log('Client IP:', req.ip);
    console.log('User-Agent:', req.headers['user-agent']?.substring(0, 50) + '...');
    console.log('Total active sessions:', sessions.size);

    res.cookie("sid", sid, {
      httpOnly: true,  // Secure: JS can't read it, but browser auto-sends it
      sameSite: "Lax", // Lowercase 's' for Express
      secure: process.env.NODE_ENV === "production",
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      path: '/' // Ensure cookie is sent with all paths
    });
    
    console.log('✓ Cookie set with sid:', sid, '\n');
  } else {
    // Session exists
    console.log(`Session validated: ${sid.substring(0, 8)}...`);
  }

  req.sessionId = sid;
  req.session = sessions.get(sid);

  next();
}
