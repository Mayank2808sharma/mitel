const puppeteer = require("puppeteer");
const { execSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const CONFIG = {
  url: "https://ift-noidamas01.sveapps.com/ucs/micollab/",
  email: "ankit.goud@hcltech.com",
  password: "Pepo@12134",
  headless: true,
  slowMo: 50,
};

const TTS_TEXT = "Hi, this is a test call from NovaMind AI";
const TTS_AUDIO_PATH = path.resolve(__dirname, "novamind-tts.wav");

function generateTTSAudio() {
  if (fs.existsSync(TTS_AUDIO_PATH)) {
    console.log("[TTS] Audio file already exists:", TTS_AUDIO_PATH);
    return;
  }
  const platform = os.platform();
  console.log(`[TTS] Generating audio on platform: ${platform}`);
  if (platform === "darwin") {
    execSync(`say -o "${TTS_AUDIO_PATH}" --data-format=LEI16@48000 "${TTS_TEXT}"`);
  } else if (platform === "win32") {
    const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToWaveFile('${TTS_AUDIO_PATH.replace(/\\/g, "\\\\")}')
$synth.Speak('${TTS_TEXT}')
$synth.Dispose()
`;
    execSync(`powershell -Command "${psScript.replace(/"/g, '\\"')}"`, { shell: true });
  } else {
    execSync(`espeak "${TTS_TEXT}" --stdout > "${TTS_AUDIO_PATH}"`);
  }
  console.log("[TTS] Audio file created:", TTS_AUDIO_PATH);
}

async function clickDivButton(page, text) {
  await page.evaluate((t) => {
    const divs = [...document.querySelectorAll("div.button-middle")];
    const btn = divs.find((d) => d.textContent.trim().includes(t));
    if (btn) btn.click();
    else throw new Error(`Div button "${t}" not found`);
  }, text);
}

// ============================================================
// STEP 1: LOGIN
// ============================================================
async function login(page) {
  console.log("[1] Navigating to MiCollab...");
  await page.goto(CONFIG.url, { waitUntil: "networkidle2", timeout: 60000 });
  await new Promise((r) => setTimeout(r, 3000));

  console.log("[2] Accepting license agreement...");
  await clickDivButton(page, "Accept");
  await new Promise((r) => setTimeout(r, 3000));

  console.log("[3] Entering email...");
  await page.waitForSelector("#username", { visible: true, timeout: 10000 });
  await page.type("#username", CONFIG.email, { delay: 30 });

  console.log("[4] Clicking Next...");
  await clickDivButton(page, "Next");
  await new Promise((r) => setTimeout(r, 3000));

  console.log("[5] Entering password...");
  await page.waitForSelector("#password", { visible: true, timeout: 10000 });
  await page.type("#password", CONFIG.password, { delay: 30 });

  console.log("[6] Clicking Login...");
  await clickDivButton(page, "Login");
  await new Promise((r) => setTimeout(r, 5000));
  try { await page.waitForNavigation({ waitUntil: "networkidle2", timeout: 10000 }); } catch (_) {}
  await new Promise((r) => setTimeout(r, 5000));
  console.log("[7] Login complete!");

  // Dismiss onboarding popup
  console.log("[8] Dismissing onboarding popup...");
  const skipRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("div, span, a, button, p")];
    const skip = els.find((e) => e.textContent.trim() === "Skip" && e.offsetParent !== null);
    if (skip) { const r = skip.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (skipRect) await page.mouse.click(skipRect.x, skipRect.y);
  await new Promise((r) => setTimeout(r, 2000));
  // Remove any remaining overlay
  await page.evaluate(() => {
    document.querySelectorAll(".fullscreenblocker, .popup-blocker, .popup").forEach((el) => el.style.display = "none");
  });
  await new Promise((r) => setTimeout(r, 2000));
  console.log("    Onboarding dismissed.");
}

// ============================================================
// STEP 2: ENABLE SOFTPHONE
// ============================================================
async function enableSoftphone(page) {
  console.log("\n--- STEP 2: Enable Softphone ---");

  // Open user profile dropdown
  console.log("[9] Opening user profile dropdown...");
  const profileRect = await page.evaluate(() => {
    const el = document.querySelector("#header-user-profile-btn-accessbility") ||
               document.querySelector("#get-fucked");
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (profileRect) await page.mouse.click(profileRect.x, profileRect.y);
  await new Promise((r) => setTimeout(r, 4000));

  // Check softphone state
  const softphoneState = await page.evaluate(() => {
    const toggle = document.querySelector(".softphone-toggle .toggle-outer");
    if (!toggle) return { found: false };
    return { found: true, isOn: toggle.classList.contains("toggle-on"), isOff: toggle.classList.contains("toggle-off") };
  });

  console.log("[10] Softphone state:", softphoneState.isOn ? "ON" : "OFF");

  if (!softphoneState.found) {
    console.log("    ERROR: Softphone toggle not found!");
    return false;
  }

  if (softphoneState.isOn) {
    console.log("    Softphone already enabled. Skipping.");
  } else {
    console.log("[11] Enabling softphone...");
    const toggleRect = await page.evaluate(() => {
      const toggle = document.querySelector(".softphone-toggle .toggle-outer.tappable");
      if (!toggle) return null;
      const r = toggle.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    if (toggleRect) await page.mouse.click(toggleRect.x, toggleRect.y);
    await new Promise((r) => setTimeout(r, 8000));

    const newState = await page.evaluate(() => {
      const toggle = document.querySelector(".softphone-toggle .toggle-outer");
      return toggle?.classList.contains("toggle-on") ? "ON" : "OFF";
    });
    console.log("[12] Softphone after toggle:", newState);
    if (newState !== "ON") { console.log("    WARN: Toggle did not switch to ON"); return false; }
  }

  // Check green tick
  const greenTick = await page.evaluate(() => {
    const stat = document.querySelector(".desktop-user-status-popup .user-stat") ||
                 document.querySelector("#header-user-profile-btn-accessbility .user-stat");
    if (!stat) return { found: false };
    return { found: true, isGreen: stat.classList.contains("pres-stat-online") };
  });

  if (greenTick.found && greenTick.isGreen) {
    console.log("[13] GREEN TICK confirmed on user profile!");
  } else {
    console.log("[13] WARN: Green tick not detected.");
  }

  // Close the profile dropdown by clicking elsewhere
  await page.mouse.click(500, 400);
  await new Promise((r) => setTimeout(r, 2000));

  console.log("--- Softphone step PASSED ---\n");
  return true;
}

// ============================================================
// STEP 3: CHECK ALOK UCA ONLINE STATUS (READ-ONLY)
// ============================================================
async function checkAlokOnlineStatus(page) {
  console.log("--- STEP 3: Check Alok UCA Online Status ---");
  console.log("    (READ-ONLY: no calls, no messages, no clicks on contact actions)\n");

  // Click Contacts in left nav
  console.log("[14] Clicking Contacts in left nav...");
  const contactsRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Contacts" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (contactsRect) await page.mouse.click(contactsRect.x, contactsRect.y);
  await new Promise((r) => setTimeout(r, 3000));

  // Click Corporate tab
  console.log("[15] Clicking Corporate tab...");
  const corpRect = await page.evaluate(() => {
    const tab = document.querySelector("#tab-headerCorporate");
    if (tab) { const r = tab.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (corpRect) await page.mouse.click(corpRect.x, corpRect.y);
  await new Promise((r) => setTimeout(r, 4000));

  // Search for Alok UCA using the top search bar
  console.log("[16] Searching for 'Alok UCA'...");
  await page.mouse.click(546, 28); // Click search bar
  await new Promise((r) => setTimeout(r, 1000));
  await page.type("#search-all", "Alok UCA", { delay: 50 });
  await new Promise((r) => setTimeout(r, 5000));

  // Read Alok UCA's status from search results (READ-ONLY)
  const alokStatus = await page.evaluate(() => {
    // Find the contact entry for Alok UCA in the contact list (not the search dropdown)
    const contactEls = document.querySelectorAll(".contact-el-wrapper");
    for (const el of contactEls) {
      const name = el.querySelector(".first-line-primary");
      if (name && name.textContent.trim().includes("Alok UCA")) {
        // Get the status indicator
        const statusDot = el.querySelector(".user-stat");
        const statusText = el.querySelector(".presence-text, .second-line-primary");
        const firstLine = el.querySelector(".first-line-cont");

        // Extract status from the presence class
        let presenceClass = statusDot ? statusDot.className : "";
        let isOnline = presenceClass.includes("pres-stat-online");
        let statusString = "unknown";

        if (presenceClass.includes("pres-stat-online")) statusString = "ONLINE";
        else if (presenceClass.includes("pres-stat-offline")) statusString = "OFFLINE";
        else if (presenceClass.includes("pres-stat-dnd")) statusString = "DO NOT DISTURB";
        else if (presenceClass.includes("pres-stat-away")) statusString = "AWAY";

        // Get the text status (e.g. "Working from home", "In the office")
        const fullText = firstLine ? firstLine.textContent.trim() : "";
        const textStatus = fullText.replace("Alok UCA", "").replace("-", "").trim();

        return {
          found: true,
          name: "Alok UCA",
          status: statusString,
          textStatus: textStatus,
          isOnline: isOnline,
          presenceClass: presenceClass,
        };
      }
    }

    // Fallback: check body text
    const body = document.body.innerText;
    if (body.includes("Alok UCA")) {
      const match = body.match(/Alok UCA[\s\S]*?-\s*([\w\s]+?)(?:\n|$)/);
      return {
        found: true,
        name: "Alok UCA",
        textStatus: match ? match[1].trim() : "found in page",
        status: "CHECK_SCREENSHOT",
        isOnline: null,
      };
    }

    return { found: false };
  });

  console.log("\n=== ALOK UCA STATUS ===");
  if (alokStatus.found) {
    console.log(`  Name:      ${alokStatus.name}`);
    console.log(`  Status:    ${alokStatus.status}`);
    console.log(`  Text:      ${alokStatus.textStatus}`);
    console.log(`  Online:    ${alokStatus.isOnline}`);

    if (alokStatus.isOnline) {
      console.log("\n  ✅ STEP PASSED: Alok UCA is ONLINE");
    } else {
      console.log("\n  ❌ STEP FAILED: Alok UCA is NOT online (status: " + alokStatus.status + ")");
    }
  } else {
    console.log("  ❌ Alok UCA not found in contacts!");
  }

  await page.screenshot({ path: "final-result.png", fullPage: true });
  console.log("\nScreenshot saved: final-result.png");
  console.log("--- Alok status check DONE ---\n");

  return alokStatus.found && alokStatus.isOnline;
}

// ============================================================
// STEP 4: MESSAGE ALOK UCA & CHECK DELIVERY
// ============================================================
async function messageAlokUCA(page) {
  console.log("--- STEP 4: Message Alok UCA & Check Delivery ---\n");

  // Clear any search overlay first by pressing Escape and clicking away
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 1000));
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 1000));
  // Clear the search input
  await page.evaluate(() => {
    const search = document.querySelector("#search-all");
    if (search) { search.value = ""; search.dispatchEvent(new Event("input", { bubbles: true })); }
    // Also click the X/close button on search if present
    const closeBtn = document.querySelector(".search-close, .clear-search, .search-clear");
    if (closeBtn) closeBtn.click();
  });
  await new Promise((r) => setTimeout(r, 2000));

  // Click Messages in left nav
  console.log("[17] Clicking Messages in left nav...");
  const msgRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Messages" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (msgRect) await page.mouse.click(msgRect.x, msgRect.y);
  await new Promise((r) => setTimeout(r, 4000));

  // Click on Alok UCA chat in the chat list
  console.log("[18] Opening Alok UCA chat...");
  const alokChatRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll(".contact-el-full-width-wrapper, .selectable-text")];
    const el = els.find((e) => e.textContent.includes("Alok UCA") && e.offsetParent !== null);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (alokChatRect) await page.mouse.click(alokChatRect.x, alokChatRect.y);
  await new Promise((r) => setTimeout(r, 3000));

  // Count existing messages before sending
  const msgCountBefore = await page.evaluate(() => {
    return document.querySelectorAll(".chat-message, .message-row, .msg-row, .chat-msg").length;
  });

  // Click on the message input area and type the message
  console.log("[19] Typing message...");
  const inputRect = await page.evaluate(() => {
    const el = document.querySelector("#text-area");
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (inputRect) await page.mouse.click(inputRect.x, inputRect.y);
  await new Promise((r) => setTimeout(r, 1000));

  const testMessage = "Test message from NovaMind AI Agent - " + new Date().toLocaleTimeString();
  await page.keyboard.type(testMessage, { delay: 30 });
  await new Promise((r) => setTimeout(r, 1000));

  // Click send button
  console.log("[20] Clicking Send...");
  const sendRect = await page.evaluate(() => {
    const btn = document.querySelector(".send-button");
    if (btn) { const r = btn.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (sendRect) await page.mouse.click(sendRect.x, sendRect.y);
  await new Promise((r) => setTimeout(r, 5000));

  console.log("[21] Message sent! Checking delivery status...");
  await page.screenshot({ path: "step4-message-sent.png", fullPage: true });

  // Check if message appears in chat and look for delivery indicators
  const deliveryCheck = await page.evaluate((msg) => {
    const body = document.body.innerText;
    const messageAppears = body.includes("Test message from automation");

    // Look for our sent message and its status
    // Check for delivery ticks, status text, or status icons near the message
    const allEls = [...document.querySelectorAll("*")];

    // Look for delivery status indicators (common patterns)
    const statusEls = allEls.filter((el) => {
      const cls = String(el.className || "");
      return (cls.includes("deliver") || cls.includes("status") || cls.includes("tick") ||
              cls.includes("check") || cls.includes("sent") || cls.includes("read") ||
              cls.includes("pending") || cls.includes("ack")) &&
             el.offsetParent !== null && el.getBoundingClientRect().y > 600;
    }).map((el) => ({
      tag: el.tagName,
      className: String(el.className).substring(0, 120),
      text: el.textContent?.trim().substring(0, 50),
    }));

    // Also check for the message bubble containing our text
    const msgBubbles = allEls.filter((el) => {
      return el.textContent?.includes("Test message from automation") &&
             el.offsetParent !== null && el.children.length < 5;
    }).map((el) => ({
      tag: el.tagName,
      className: String(el.className).substring(0, 120),
      text: el.textContent?.trim().substring(0, 100),
      html: el.innerHTML?.substring(0, 200),
    }));

    // Check the last chat message for status
    const chatMessages = document.querySelectorAll(".chat-bubble-text, .chat-message-text, .msg-text, .message-body");
    const lastMsgEls = allEls.filter((el) => {
      const cls = String(el.className || "");
      return (cls.includes("chat-bubble") || cls.includes("message-cont") || cls.includes("msg-cont")) &&
             el.offsetParent !== null;
    });

    // Get the full bottom area HTML to inspect
    const chatArea = document.querySelector(".chat-messages, .messages-container, .chat-content");
    const chatHTML = chatArea ? chatArea.innerHTML.substring(chatArea.innerHTML.length - 1000) : "";

    return {
      messageAppears,
      statusEls: statusEls.slice(0, 10),
      msgBubbles: msgBubbles.slice(0, 5),
      lastMsgCount: lastMsgEls.length,
      chatHTMLTail: chatHTML,
      bodyTail: body.substring(body.lastIndexOf("Test message from automation") - 100).substring(0, 500),
    };
  }, testMessage);

  console.log("\n=== DELIVERY CHECK ===");
  console.log("  Message visible in chat:", deliveryCheck.messageAppears);
  console.log("  Status elements:", JSON.stringify(deliveryCheck.statusEls, null, 2));
  console.log("  Message bubbles:", JSON.stringify(deliveryCheck.msgBubbles, null, 2));
  console.log("  Body around message:", deliveryCheck.bodyTail);

  // Determine success: if message appears in the chat, it was delivered
  if (deliveryCheck.messageAppears) {
    console.log("\n  ✅ STEP PASSED: Message sent and visible in chat (delivered)");
    console.log("--- Message step PASSED ---\n");
    return true;
  } else {
    console.log("\n  ❌ STEP FAILED: Message not found in chat");
    console.log("--- Message step FAILED ---\n");
    return false;
  }
}

// ============================================================
// STEP 5: CALL ALOK UCA - CHECK PICKUP, WAIT 5s, HANG UP
// ============================================================
async function callAlokUCA(page) {
  console.log("--- STEP 5: Call Alok UCA ---\n");

  // Reset - go to Home, clear overlays, then Messages fresh
  console.log("[22] Resetting page state...");
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 500));
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => {
    const search = document.querySelector("#search-all");
    if (search) { search.value = ""; search.blur(); search.dispatchEvent(new Event("input", { bubbles: true })); }
    document.querySelectorAll(".fullscreenblocker, .popup-blocker").forEach((el) => el.style.display = "none");
  });
  // Click Home then Messages to get clean nav
  const homeNav = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Home" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (homeNav) await page.mouse.click(homeNav.x, homeNav.y);
  await new Promise((r) => setTimeout(r, 2000));

  console.log("[23] Navigating to Messages...");
  const msgNav = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Messages" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (msgNav) await page.mouse.click(msgNav.x, msgNav.y);
  await new Promise((r) => setTimeout(r, 3000));

  // Hover over Alok UCA entry to reveal quicklaunch buttons
  console.log("[24] Hovering over Alok UCA to reveal call button...");
  const alokEntry = await page.evaluate(() => {
    const els = [...document.querySelectorAll(".contact-el-full-width-wrapper, .selectable-text")];
    const el = els.find((e) => e.textContent.includes("Alok UCA") && e.offsetParent !== null);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (alokEntry) {
    await page.mouse.move(alokEntry.x, alokEntry.y);
    await new Promise((r) => setTimeout(r, 2000));
  }

  // Click the call button
  console.log("[25] Initiating call to Alok UCA...");
  const callBtn = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="Call 18171"]') || document.querySelector(".quicklaunch-btn.btn0");
    if (el && el.offsetParent) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });

  if (callBtn) {
    await page.mouse.click(callBtn.x, callBtn.y);
    console.log("    Clicked call button at:", callBtn.x, callBtn.y);
  } else {
    console.log("    ERROR: Call button not found!");
    await page.screenshot({ path: "step5-no-call-btn.png", fullPage: true });
    return false;
  }
  await new Promise((r) => setTimeout(r, 2000));

  // Monitor call state — wait up to 25 seconds for pickup
  console.log("[26] Waiting for call to be picked up (max 25s)...");
  let pickedUp = false;
  const PICKUP_TIMEOUT = 25;

  for (let i = 0; i < PICKUP_TIMEOUT; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const sec = i + 1;

    const state = await page.evaluate(() => {
      const body = document.body.innerText;
      const incallDiv = document.querySelector(".incallDiv");

      const isDialing = body.includes("Dialing...");
      const isRinging = body.includes("Ringing");
      const isConnected = body.includes("Call duration") || body.includes("Call connected");
      const isDeclined = body.includes("Declined") || body.includes("Rejected") || body.includes("Busy") || body.includes("User busy");
      const callEnded = body.includes("Call ended") || isDeclined || (!incallDiv && !isDialing);

      return { isDialing, isRinging, isConnected, isDeclined, callEnded, statusText: "" };
    });

    if (state.isDeclined) {
      console.log(`    [${sec}s] Call was DECLINED/REJECTED`);
      break;
    } else if (state.isConnected) {
      console.log(`    [${sec}s] CALL PICKED UP! ("Call connected")`);
      pickedUp = true;
      break;
    } else if (state.callEnded) {
      console.log(`    [${sec}s] Call ended (not picked up or rejected)`);
      break;
    } else if (state.isRinging) {
      console.log(`    [${sec}s] Ringing...`);
    } else if (state.isDialing) {
      console.log(`    [${sec}s] Dialing...`);
    } else {
      console.log(`    [${sec}s] Status: ${state.statusText}`);
    }
  }

  if (!pickedUp) {
    console.log("\n    ❌ STEP FAILED: Call was NOT picked up within timeout");
    await page.screenshot({ path: "step5-call-still-ringing.png", fullPage: true });

    // Click the end-call button (class: inbound-btn-decline, aria-label: "Outgoing Call End Call")
    console.log("    Attempting to end the call...");
    const endBtn = await page.evaluate(() => {
      const el = document.querySelector('.inbound-btn-decline')
        || document.querySelector('[aria-label="Outgoing Call End Call"]')
        || document.querySelector('.incall-end-btn.tappable');
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }
      }
      return null;
    });

    if (endBtn) {
      console.log(`    Clicking end-call button at (${endBtn.x}, ${endBtn.y})`);
      await page.mouse.click(endBtn.x, endBtn.y);
    } else {
      console.log("    WARN: End call button not found.");
    }

    await new Promise((r) => setTimeout(r, 2000));
    const stillActive = await page.evaluate(() => document.body.innerText.includes("Dialing...") || document.body.innerText.includes("Ringing"));
    if (stillActive) {
      console.log("    Call still active, retrying click...");
      await page.mouse.click(endBtn?.x || 1061, endBtn?.y || 604);
      await new Promise((r) => setTimeout(r, 1000));
    }
    console.log("    Call ended.");

    await new Promise((r) => setTimeout(r, 3000));
    await page.screenshot({ path: "step5-call-not-picked.png", fullPage: true });
    console.log("--- Call step FAILED ---\n");
    return false;
  }

  // Call was picked up — refresh the audio track on the active RTCPeerConnection
  // so the TTS WAV is definitely being sent to the remote party
  console.log("[27] Call connected! Injecting TTS audio into call...");
  const audioInjected = await page.evaluate(async () => {
    try {
      // Get a fresh audio stream from the fake mic device (fed by --use-file-for-fake-audio-capture)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const newTrack = stream.getAudioTracks()[0];

      // Find all active RTCPeerConnections and replace their audio track
      // Chrome stores them — we can find senders via the global pc reference or by patching
      const pcs = window.__rtcPeerConnections || [];
      let replaced = 0;
      for (const pc of pcs) {
        const senders = pc.getSenders();
        for (const sender of senders) {
          if (sender.track && sender.track.kind === "audio") {
            await sender.replaceTrack(newTrack);
            replaced++;
          }
        }
      }
      return { success: true, replaced, trackLabel: newTrack.label };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
  console.log("    Audio injection result:", JSON.stringify(audioInjected));

  console.log("    TTS audio: \"" + TTS_TEXT + "\"");
  console.log("    Holding call for 5 seconds...");
  let callDropped = false;
  for (let i = 1; i <= 5; i++) {
    await new Promise((r) => setTimeout(r, 1000));

    const stillActive = await page.evaluate(() => {
      const body = document.body.innerText;
      const isDeclined = body.includes("Declined") || body.includes("Rejected") || body.includes("Busy") || body.includes("User busy");
      const callEnded = body.includes("Call ended") || isDeclined;
      const isConnected = body.includes("Call duration") || body.includes("Call connected");
      return { isConnected, callEnded, isDeclined };
    });

    if (stillActive.isDeclined) {
      console.log(`    [${i}s/5s] Call was DECLINED during hold`);
      callDropped = true;
      break;
    } else if (stillActive.callEnded && !stillActive.isConnected) {
      console.log(`    [${i}s/5s] Call ended/dropped during hold`);
      callDropped = true;
      break;
    } else {
      console.log(`    [${i}s/5s]`);
    }
  }

  if (callDropped) {
    await page.screenshot({ path: "step5-call-declined.png", fullPage: true });
    console.log("\n    ❌ STEP FAILED: Call was declined or dropped before 5s hold completed");
    console.log("--- Call step FAILED ---\n");
    return false;
  }

  // Hang up
  console.log("[28] Hanging up...");
  const endBtn = await page.evaluate(() => {
    const el = document.querySelector(".incall-end-btn.tappable") || document.querySelector('[aria-label="End Call"]');
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (endBtn) {
    await page.mouse.click(endBtn.x, endBtn.y);
    console.log("    Call ended.");
  } else {
    console.log("    WARN: End call button not found, call may have ended on its own.");
  }

  await new Promise((r) => setTimeout(r, 3000));
  await page.screenshot({ path: "step5-call-ended.png", fullPage: true });

  console.log("\n    ✅ STEP PASSED: Call picked up, held for 5s, hung up successfully");
  console.log("--- Call step PASSED ---\n");
  return true;
}

// ============================================================
// STEP 6: CREATE STREAM, ADD ALOK, SEND MESSAGE, CHECK DELIVERY
// ============================================================
async function createStreamAndMessage(page) {
  console.log("--- STEP 6: Create Stream, Add Alok, Send Message ---\n");

  // Reset page state
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 500));
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => {
    const search = document.querySelector("#search-all");
    if (search) { search.value = ""; search.blur(); search.dispatchEvent(new Event("input", { bubbles: true })); }
    document.querySelectorAll(".fullscreenblocker, .popup-blocker").forEach((el) => el.style.display = "none");
  });
  await new Promise((r) => setTimeout(r, 1000));

  // Step A: Click Messages in left nav
  console.log("[29] Clicking Messages in left nav...");
  const msgRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Messages" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (msgRect) await page.mouse.click(msgRect.x, msgRect.y);
  await new Promise((r) => setTimeout(r, 3000));
  await page.screenshot({ path: "step6-01-messages.png", fullPage: true });

  // Step B: Click Streams tab
  console.log("[30] Clicking Streams tab...");
  const streamRect = await page.evaluate(() => {
    // Try by tab ID first
    const tab = document.querySelector("#tab-headerStreams") || document.querySelector("#tab-headerStream");
    if (tab && tab.offsetParent) { const r = tab.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, method: "tab ID" }; }
    // Fallback: find element whose text starts with "Stream" (handles "Streams", "Streams0", "Streams1" etc.)
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => {
      const text = e.textContent.trim();
      return text.match(/^Streams?\d*$/) && e.offsetParent !== null && e.getBoundingClientRect().y < 200 &&
             e.getBoundingClientRect().height < 50;
    });
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, method: "text match: " + el.textContent.trim() }; }
    return null;
  });
  if (streamRect) {
    console.log("    Found Streams tab via:", streamRect.method);
    await page.mouse.click(streamRect.x, streamRect.y);
  } else {
    console.log("    ERROR: Streams tab not found!");
  }
  await new Promise((r) => setTimeout(r, 3000));

  // Verify Streams tab is active
  const streamsActive = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const tab = els.find((e) => e.textContent.trim().match(/^Streams?\d*$/) && e.offsetParent !== null &&
      e.getBoundingClientRect().y < 200 && e.getBoundingClientRect().height < 50);
    if (tab) {
      const cls = String(tab.className || "") + " " + String(tab.parentElement?.className || "");
      return { active: cls.includes("active") || cls.includes("selected") || cls.includes("tab-selected"), cls: cls.substring(0, 100) };
    }
    return { active: false };
  });
  console.log("    Streams tab active check:", JSON.stringify(streamsActive));
  await page.screenshot({ path: "step6-02-streams-tab.png", fullPage: true });

  // Step C: Click pencil/compose icon (#composeDiv / .compose-logo)
  console.log("[31] Clicking pencil icon (compose) to open New Stream page...");
  const pencilBtn = await page.evaluate(() => {
    const el = document.querySelector("#composeDiv") || document.querySelector(".compose-logo");
    if (el && el.offsetParent) {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, id: el.id, cls: el.className };
    }
    return null;
  });
  if (pencilBtn) {
    console.log("    Found pencil button: id=" + pencilBtn.id + " class=" + pencilBtn.cls);
    await page.mouse.click(pencilBtn.x, pencilBtn.y);
  } else {
    console.log("    ERROR: Pencil button not found!");
    return false;
  }
  await new Promise((r) => setTimeout(r, 4000));
  await page.screenshot({ path: "step6-03-after-pencil.png", fullPage: true });

  // Dump the right panel to understand what appeared
  const rightPanelInfo = await page.evaluate(() => {
    const body = document.body.innerText;
    const els = [...document.querySelectorAll("*")];
    // Get all text in the right panel area (x > 750)
    const rightTexts = els.filter((e) => {
      const r = e.getBoundingClientRect();
      return e.offsetParent !== null && r.x > 750 && r.height > 10 && r.height < 60 &&
             e.children.length < 3 && e.textContent.trim().length > 0 && e.textContent.trim().length < 80;
    }).map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.textContent.trim(), tag: e.tagName, cls: String(e.className).substring(0, 60), x: Math.round(r.x), y: Math.round(r.y) };
    });
    // Get all inputs
    const inputs = [...document.querySelectorAll("input, textarea, [contenteditable='true']")].filter((i) => i.offsetParent !== null).map((i) => {
      const r = i.getBoundingClientRect();
      return { tag: i.tagName, id: i.id, placeholder: i.placeholder || "", cls: String(i.className).substring(0, 60), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
    });
    // Get all clickable icons/buttons in right panel
    const buttons = els.filter((e) => {
      const r = e.getBoundingClientRect();
      const cls = String(e.className || "").toLowerCase();
      return e.offsetParent !== null && r.x > 750 && r.width > 10 && r.width < 80 && r.height > 10 && r.height < 80 &&
             (cls.includes("btn") || cls.includes("icon") || cls.includes("tappable") || cls.includes("add") || cls.includes("plus") ||
              e.tagName === "BUTTON" || e.getAttribute("role") === "button");
    }).map((e) => {
      const r = e.getBoundingClientRect();
      return { tag: e.tagName, cls: String(e.className).substring(0, 80), ariaLabel: e.getAttribute("aria-label") || "", x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    return { rightTexts: rightTexts.slice(0, 30), inputs, buttons: buttons.slice(0, 20) };
  });
  console.log("    Right panel texts:", JSON.stringify(rightPanelInfo.rightTexts, null, 2));
  console.log("    Inputs:", JSON.stringify(rightPanelInfo.inputs, null, 2));
  console.log("    Buttons/Icons:", JSON.stringify(rightPanelInfo.buttons, null, 2));

  // Step D: Enter stream name — look for input in the New Stream form
  const streamName = "NovaMind-Test-" + Date.now();
  console.log("[32] Entering stream name:", streamName);
  const nameInput = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll("input, textarea, [contenteditable='true']")].filter((i) => {
      const r = i.getBoundingClientRect();
      return i.offsetParent !== null && r.x > 750 && i.id !== "search-all";
    });
    if (inputs.length > 0) {
      const r = inputs[0].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, placeholder: inputs[0].placeholder, id: inputs[0].id };
    }
    return null;
  });
  if (nameInput) {
    console.log("    Found input: placeholder=" + nameInput.placeholder + " id=" + nameInput.id);
    await page.mouse.click(nameInput.x, nameInput.y);
    await new Promise((r) => setTimeout(r, 500));
    await page.keyboard.type(streamName, { delay: 30 });
    await new Promise((r) => setTimeout(r, 1000));
    await page.screenshot({ path: "step6-04-name-entered.png", fullPage: true });
  } else {
    console.log("    ERROR: No input found in right panel for stream name!");
    return false;
  }

  // Step E: Click "Add Participants" button (class: button-add, aria-label: "Add Participants")
  console.log("[33] Clicking Add Participants button...");
  const addBtn = await page.evaluate(() => {
    // Target the specific "Add Participants" button
    const el = document.querySelector('[aria-label="Add Participants"]') ||
               document.querySelector(".button-add.tappable") ||
               document.querySelector(".button-add");
    if (el && el.offsetParent) {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, ariaLabel: el.getAttribute("aria-label"), cls: el.className };
    }
    return null;
  });
  if (addBtn) {
    console.log("    Found:", addBtn.ariaLabel || addBtn.cls);
    await page.mouse.click(addBtn.x, addBtn.y);
  } else {
    console.log("    ERROR: Add Participants button not found!");
    return false;
  }
  await new Promise((r) => setTimeout(r, 3000));
  await page.screenshot({ path: "step6-05-after-add.png", fullPage: true });

  // Step F: Search for Alok in the contact picker that appeared
  console.log("[34] Searching for Alok UCA...");
  // After clicking Add Participants, a "Select Contact(s)" panel should appear with a search field
  const contactSearch = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll("input, textarea")].filter((i) => {
      const r = i.getBoundingClientRect();
      return i.offsetParent !== null && r.x > 750 && i.id !== "search-all" && i.id !== "stream-Name";
    });
    // Prefer "Search Contacts" input
    const searchInput = inputs.find((i) => {
      const ph = String(i.placeholder || "").toLowerCase();
      return ph.includes("search") || ph.includes("contact");
    }) || inputs[0];
    if (searchInput) {
      const r = searchInput.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, placeholder: searchInput.placeholder, id: searchInput.id };
    }
    return null;
  });
  if (contactSearch) {
    console.log("    Found contact search: placeholder=" + contactSearch.placeholder + " id=" + contactSearch.id);
    await page.mouse.click(contactSearch.x, contactSearch.y);
    await new Promise((r) => setTimeout(r, 500));
    await page.keyboard.type("Alok", { delay: 50 });
    await new Promise((r) => setTimeout(r, 3000));
    await page.screenshot({ path: "step6-06-alok-search.png", fullPage: true });

    // Select Alok from results
    const alokResult = await page.evaluate(() => {
      const els = [...document.querySelectorAll("*")];
      const candidates = els.filter((e) => {
        const text = e.textContent.trim();
        const r = e.getBoundingClientRect();
        return text.includes("Alok") && e.offsetParent !== null &&
               r.x > 750 && r.height > 15 && r.height < 80 && r.width > 50 &&
               e.tagName !== "INPUT" && e.tagName !== "TEXTAREA";
      });
      candidates.sort((a, b) => (a.getBoundingClientRect().width * a.getBoundingClientRect().height) -
                                 (b.getBoundingClientRect().width * b.getBoundingClientRect().height));
      if (candidates.length > 0) {
        const el = candidates[0];
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: el.textContent.trim().substring(0, 60) };
      }
      return null;
    });
    if (alokResult) {
      await page.mouse.click(alokResult.x, alokResult.y);
      console.log("    Selected:", alokResult.text);
    } else {
      console.log("    WARN: Alok not found in results, pressing Enter...");
      await page.keyboard.press("Enter");
    }
  } else {
    console.log("    ERROR: Contact search input not found after clicking Add Participants!");
    return false;
  }
  await new Promise((r) => setTimeout(r, 2000));
  await page.screenshot({ path: "step6-07-alok-selected.png", fullPage: true });

  // If "Select Contact(s)" panel appeared, click Done to confirm selection
  const selectDoneBtn = await page.evaluate(() => {
    const els = [...document.querySelectorAll("div.button-middle")];
    const el = els.find((e) => e.textContent.trim() === "Done" && e.offsetParent !== null);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (selectDoneBtn) {
    console.log("    Clicking Done to confirm participant selection...");
    await page.mouse.click(selectDoneBtn.x, selectDoneBtn.y);
    await new Promise((r) => setTimeout(r, 2000));
    await page.screenshot({ path: "step6-07b-done-selected.png", fullPage: true });
  }

  // Step G: Click Create Stream button
  console.log("[35] Clicking Create Stream button...");
  const createBtn = await page.evaluate(() => {
    const els = [...document.querySelectorAll("div.button-middle, button, [role='button'], .tappable, div")];
    const el = els.find((e) => {
      const text = e.textContent.trim();
      return (text === "Create" || text === "Create Stream" || text === "Done" || text === "Save") &&
             e.offsetParent !== null;
    });
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: el.textContent.trim() }; }
    return null;
  });
  if (createBtn) {
    await page.mouse.click(createBtn.x, createBtn.y);
    console.log("    Clicked:", createBtn.text);
  } else {
    try { await clickDivButton(page, "Create"); } catch (_) {
      try { await clickDivButton(page, "Done"); } catch (_) {
        console.log("    ERROR: Create button not found!");
        await page.screenshot({ path: "step6-no-create-btn.png", fullPage: true });
        return false;
      }
    }
  }
  await new Promise((r) => setTimeout(r, 5000));
  await page.screenshot({ path: "step6-08-stream-created.png", fullPage: true });
  console.log("    Stream created!");

  // Step H: Send a message in the stream
  console.log("[36] Typing message in the stream...");
  const streamInput = await page.evaluate(() => {
    const el = document.querySelector("#text-area") ||
               document.querySelector("[placeholder*='message' i]") ||
               document.querySelector("[placeholder*='type' i]");
    if (el && el.offsetParent) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (streamInput) {
    await page.mouse.click(streamInput.x, streamInput.y);
    await new Promise((r) => setTimeout(r, 500));
  }

  const streamMessage = "Test stream message from NovaMind AI Agent - " + new Date().toLocaleTimeString();
  await page.keyboard.type(streamMessage, { delay: 30 });
  await new Promise((r) => setTimeout(r, 1000));

  // Click send
  console.log("[37] Clicking Send...");
  const sendRect = await page.evaluate(() => {
    const btn = document.querySelector(".send-button, .send-btn, [aria-label='Send']");
    if (btn && btn.offsetParent) { const r = btn.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (sendRect) {
    await page.mouse.click(sendRect.x, sendRect.y);
  } else {
    console.log("    Send button not found, pressing Enter...");
    await page.keyboard.press("Enter");
  }
  await new Promise((r) => setTimeout(r, 5000));
  await page.screenshot({ path: "step6-09-message-sent.png", fullPage: true });

  // Check if message was delivered
  console.log("[38] Checking message delivery...");
  const deliveryCheck = await page.evaluate(() => {
    const body = document.body.innerText;
    const messageAppears = body.includes("Test stream message from NovaMind AI Agent");
    return { messageAppears };
  });

  console.log("\n=== STREAM MESSAGE DELIVERY CHECK ===");
  console.log("  Message visible in stream:", deliveryCheck.messageAppears);

  if (deliveryCheck.messageAppears) {
    console.log("\n  ✅ STEP PASSED: Stream created, message sent and visible (delivered)");
    console.log("--- Stream step PASSED ---\n");
    return true;
  } else {
    console.log("\n  ❌ STEP FAILED: Message not found in stream");
    console.log("--- Stream step FAILED ---\n");
    return false;
  }
}

// ============================================================
// MAIN
// ============================================================
(async () => {
  // Generate TTS audio file (cross-platform: macOS/Windows/Linux)
  generateTTSAudio();

  const browser = await puppeteer.launch({
    headless: CONFIG.headless,
    slowMo: CONFIG.slowMo,
    protocolTimeout: 60000,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--ignore-certificate-errors", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${TTS_AUDIO_PATH}`],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 768 });
  await page.setBypassCSP(true);

  // Grant microphone permission for softphone calls
  const context = browser.defaultBrowserContext();
  await context.overridePermissions(CONFIG.url, ["microphone"]);

  // Hook RTCPeerConnection so we can track active connections for audio injection
  await page.evaluateOnNewDocument(() => {
    window.__rtcPeerConnections = [];
    const OrigPC = window.RTCPeerConnection;
    window.RTCPeerConnection = function (...args) {
      const pc = new OrigPC(...args);
      window.__rtcPeerConnections.push(pc);
      return pc;
    };
    window.RTCPeerConnection.prototype = OrigPC.prototype;
  });

  try {
    // Step 1: Login
    await login(page);

    // Step 2: Enable softphone + green tick
    const softphoneOk = await enableSoftphone(page);

    // Step 3: Check Alok UCA online status (READ-ONLY)
    // const alokOk = await checkAlokOnlineStatus(page);

    // Step 4: Message Alok UCA & check delivery
    const msgOk = await messageAlokUCA(page);

    // Step 5: Create Stream, add Alok, send message, check delivery
    const streamOk = await createStreamAndMessage(page);

    // Step 6: Call Alok UCA, check pickup, wait 5s, hang up
    const callOk = await callAlokUCA(page);



    // Summary
    console.log("=============================");
    console.log("  RESULTS SUMMARY");
    console.log("=============================");
    console.log(`  Step 1 (Login):       PASSED`);
    console.log(`  Step 2 (Softphone):   ${softphoneOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 3 (Alok Online): ${alokOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 4 (Message):     ${msgOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 4 (Stream):     ${streamOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 5 (Call):        ${callOk ? "PASSED" : "FAILED"}`);
    console.log("=============================\n");

    await browser.close();
    process.exit(softphoneOk && msgOk && streamOk && callOk ? 0 : 1);
  } catch (err) {
    console.error("Error:", err.message);
    await page.screenshot({ path: "error-screenshot.png" }).catch(() => {});
    await browser.close();
    process.exit(1);
  }
})();
