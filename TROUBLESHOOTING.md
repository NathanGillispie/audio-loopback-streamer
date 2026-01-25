# Troubleshooting Guide - Audio Not Working

## Quick Diagnostic Steps

### 1. Check the Debug Panel
Look at the **"🔍 Debug Info"** section at the top of the app. You should see:

✅ **Good state:**
```
• Session Cookie: httpOnly (hidden from JS, auto-sent by browser)
• WebSocket: connected ✓
• AudioContext: running
• Master Gain: ✓ created
• MediaStream: ✓ created
• Audio Element: playing (vol: 0.01)
• Silent Audio: playing
• Playing: yes ▶️
• Buffer Queue: 0-50 chunks (changes as data flows)
• Reconnect Attempts: 0/10
• MediaStream Tracks: 1 (enabled)
```

❌ **Problem indicators:**
- `AudioContext: suspended` → Audio context needs to resume
- `MediaStream: ✗ not available` → MediaStream failed (non-critical, audio should still work)
- `WebSocket: not connected` → No connection to server
- `Buffer Queue: 0 chunks` (stays at 0) → Not receiving audio data

### 2. Use the Test Tone Button
1. Click "🎵 Start Audio"
2. Click "🔊 Test Tone" button
3. You should hear a brief beep

**If you hear the test tone:** Your audio output is working! Problem is with the audio data flow.
**If you don't hear the test tone:** Basic audio setup has an issue.

### 3. Check the Logs
Look at the "System Logs" section for these key messages:

**Successful startup should show:**
```
✓ MediaStream setup complete
✓ iOS audio session keepalive active
▶️ Starting playback...
✅ Playback active - listening for audio data...
✓ Receiving audio data (XXXXX bytes)
✓ Playing audio (X buffers processed)
```

**Problem indicators:**
- `MediaStream setup failed:` → MediaStream error (shouldn't break audio completely)
- `Received audio but context not initialized` → Audio started before initialization
- `Playback error:` → Error in audio playback loop
- No "Receiving audio data" message → Not getting data from server

## Understanding the Session Cookie

**IMPORTANT:** The session cookie (`sid`) is set as `httpOnly`, which means:
- ✅ The browser automatically sends it with ALL requests (including WebSocket)
- ❌ JavaScript **cannot** read it via `document.cookie`
- ✅ This is more secure (prevents XSS attacks)

**What you'll see in Debug Info:**
```
• Session Cookie: httpOnly (hidden from JS, auto-sent by browser)
```

This is NORMAL and CORRECT! The cookie is working even though you can't see it in JavaScript.

## WebSocket Connection Issues

### Issue: WebSocket Shows "not connected" or "closed"

**Most Common Cause:** Cookie not being sent, or server rejecting connection

**Check Debug Info:**
```
• WebSocket: closed ✗ (code XXXX)
```

**What this means:**
- The `/stream` endpoint sets a cookie called `sid`
- WebSocket connection REQUIRES this cookie to connect
- If cookie isn't sent or is invalid, connection is rejected with code 1008

**Check the logs for:**
- "WebSocket closed: Policy violation (likely invalid session/cookie) (code 1008)"
- "🔒 Session invalid! Cookie may have expired"

**Backend logs will show exactly what's wrong:**
```
=== WebSocket Connection Attempt ===
Cookies received: { sid: 'some-uuid-here' }   ← Should have sid
✓ Session validated: some-uuid-here           ← Working!
```

OR if failing:
```
Cookies received: {}                          ← Empty! No cookie sent!
❌ Connection rejected: Invalid or missing session ID
```

**Solutions:**

1. **Check backend logs first** - They show if cookie was sent
2. **Refresh the page** - Gets a fresh cookie
3. **Check browser cookie settings** - Make sure cookies are enabled
4. **Check browser console** - Look for "[WebSocket Debug]" messages
5. **Try in regular browser** - Test if PWA has cookie issues

### Issue: WebSocket Keeps Disconnecting and Reconnecting

**Check the close code in logs:**

Common close codes:
- **1008 - Policy violation**: Cookie expired or invalid (fetch new cookie)
- **1006 - Abnormal closure**: Network issue or server crashed
- **1000 - Normal closure**: Server intentionally closed (check backend)

**In Debug Info, check:**
```
• Reconnect Attempts: 5/10     ← If increasing, something's wrong
```

If you see this pattern in logs:
```
WebSocket closed: Policy violation (code 1008)
🔒 Session invalid! Cookie may have expired
Fetching fresh cookie before reconnect...
```

This is normal recovery - the app will fetch a new cookie and reconnect.

## Common Issues

### Issue 1: No Audio Playing At All

**Check:**
1. Is WebSocket connected? (check Status Panel)
2. Click "🔊 Test Tone" - do you hear it?
3. Are you receiving audio data? Look for "Receiving audio data" in logs
4. Is Buffer Queue increasing? Check Debug Info

**Solutions:**
- If test tone works but no audio: Server isn't sending data or wrong format
- If test tone doesn't work: Click "Start Audio" button again
- Check browser permissions for audio

### Issue 2: Audio Was Working, Now It's Not

**Check:**
1. Audio Context state in Debug Info
2. WebSocket connection status

**Solutions:**
- If AudioContext is "suspended": It should auto-resume in 1-2 seconds
- If WebSocket is "not connected": It should auto-reconnect
- Try refreshing the page

### Issue 3: MediaStream Errors in Logs

**This is usually OK!** The MediaStream is for iOS lock screen support. If it fails:
- Audio should still play through speakers
- Lock screen support may not work
- Everything else functions normally

If you see `MediaStream setup failed:`, that's informational - audio will work without it.

### Issue 4: Audio Stops When Screen Locks (iOS)

This is the iOS lock screen issue. Check Debug Info:
- `MediaStream: ✓ created` - Good, lock screen support enabled
- `Audio Element: playing` - MediaStream is active

**If MediaStream shows ✗ not available:**
- Audio will stop when screen locks (iOS limitation)
- This is expected if MediaStream failed to initialize
- Audio will work fine when screen is on

### Issue 5: Buffer Queue Stuck at 0

**Meaning:** WebSocket is connected but no audio data arriving.

**Check:**
1. Is the backend server capturing audio?
2. Check backend console for errors
3. Is another app using the audio device?

**Solutions:**
- Restart the backend server
- Check audio device in backend
- Verify firewall isn't blocking WebSocket

### Issue 6: Buffer Queue Growing Too Large

**Meaning:** Audio data arriving faster than playback.

**Check Debug Info:**
- If Buffer Queue > 100: Audio is lagging

**Solutions:**
- This usually resolves itself
- If persistent: Refresh the page

## Test Sequence for Diagnosis

Run this sequence and note what happens:

1. **Open app** → Check Debug Info, what does it show?
2. **Click "Start Audio"** → What messages appear in logs?
3. **Click "Test Tone"** → Do you hear a beep?
4. **Wait 5 seconds** → Any "Receiving audio data" messages?
5. **Wait 10 seconds** → Any "Playing audio" messages?
6. **Check Buffer Queue** → Is it changing (going up/down)?

**Report these results:** This will help diagnose the exact issue.

## Recovery Steps

If audio is completely broken:

### Method 1: Soft Reset
1. Click "Stop Playback" (if visible)
2. Refresh the page (swipe down to reload)
3. Click "Start Audio" again

### Method 2: Hard Reset  
1. Close the PWA completely (swipe up to close)
2. Reopen from home screen
3. Click "Start Audio"

### Method 3: Reinstall PWA
1. Delete the app from home screen
2. Open in Safari browser
3. Re-add to home screen
4. Open and click "Start Audio"

## Reading Backend Server Logs

The backend now has extensive logging to help debug connection issues.

### When cookie is created (first visit):
```
=== New Session Created ===
Session ID: a1b2c3d4-e5f6-...
Client IP: ::1
Total active sessions: 1
✓ Cookie set with sid: a1b2c3d4-e5f6-...

=== /stream endpoint hit ===
Session ID: a1b2c3d4-e5f6-...
Cookie in request: ✓ present
✓ Response sent with cookie
```

### When WebSocket connects successfully:
```
=== WebSocket Connection Attempt ===
Client IP: ::1
Cookies received: { sid: 'a1b2c3d4-e5f6-...' }
Session ID (sid): a1b2c3d4-e5f6-...
✓ Session validated: a1b2c3d4-e5f6-...
✓ Welcome message sent
✓ WebSocket client connected successfully
```

### When WebSocket connection fails:
```
=== WebSocket Connection Attempt ===
Cookies received: {}
Session ID (sid): NONE
❌ Connection rejected: Invalid or missing session ID
Available sessions: [ 'a1b2c3d4-e5f6-...' ]
```

**What to look for:**
1. "Cookies received: {}" means NO cookie was sent
2. "Session ID (sid): NONE" confirms the cookie is missing
3. "Available sessions:" shows what sessions exist on server

## What to Report

If audio still doesn't work, report:

1. **Debug Info snapshot** - Screenshot or copy all lines (especially Session Cookie line!)
2. **Last 5-10 log messages** - What does it say?
3. **Backend server logs** - Last 20-30 lines from terminal
4. **Test tone result** - Did you hear it?
5. **iOS version** - Settings → General → About
6. **What you were doing** - Steps that led to the problem

### Critical Debug Info to Include:
```
• Session Cookie: httpOnly (hidden from JS, auto-sent by browser)
• WebSocket: [state and code]  ← The important one!
• Reconnect Attempts: X/10
```

### Critical Backend Logs to Include:
- Any "❌ Connection rejected" messages
- "Cookies received:" line - Shows if browser sent cookie
- "Session ID (sid):" line - Shows if cookie was valid

**The backend logs are the source of truth for cookie issues!**

## Known Limitations

- **iOS Safari browser mode**: Limited background support, install as PWA
- **iOS screen lock**: May not work if MediaStream fails (check Debug Info)
- **First use**: May need to click "Start Audio" twice (browser permissions)
- **Notification swipe**: May pause if MediaStream isn't running

## Still Not Working?

The debug info and logs are specifically designed for troubleshooting without a Mac. Make sure to:

1. Take a screenshot of the Debug Info panel
2. Copy the last 10-20 log entries
3. Note what the test tone does
4. Report the iOS version

This information will pinpoint the exact issue!
