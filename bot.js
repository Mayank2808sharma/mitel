const puppeteer = require("puppeteer");
const { execSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const CONFIG = {
  url: "https://ift-noidamas01.sveapps.com/ucs/micollab/",
  email: process.env.BOT_EMAIL,
  password: process.env.BOT_PASSWORD,
  headless: true,
  slowMo: 50,
};

const TTS_TEXT = "Hi, this is a test call from NovaMind AI";
const TTS_AUDIO_PATH = path.resolve(__dirname, "novamind-tts.wav");

function generateTTSAudio() {
  if (fs.existsSync(TTS_AUDIO_PATH)) return;
  const tmpPath = TTS_AUDIO_PATH + ".tmp";
  try {
    const platform = os.platform();
    if (platform === "darwin") {
      execSync(`say -o "${tmpPath}" --data-format=LEI16@48000 "${TTS_TEXT}"`);
    } else if (platform === "win32") {
      const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToWaveFile('${tmpPath.replace(/\\/g, "\\\\")}')
$synth.Speak('${TTS_TEXT}')
$synth.Dispose()
`;
      execSync(`powershell -Command "${psScript.replace(/"/g, '\\"')}"`, { shell: true });
    } else {
      execSync(`espeak "${TTS_TEXT}" --stdout > "${tmpPath}"`);
    }
    fs.renameSync(tmpPath, TTS_AUDIO_PATH);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch (_) {}
    console.error("ERROR: TTS audio generation failed:", err.message);
    process.exit(1);
  }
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

  console.log("[3] Entering credentials...");
  await page.waitForSelector("#username", { visible: true, timeout: 10000 });
  await page.type("#username", CONFIG.email, { delay: 30 });
  await clickDivButton(page, "Next");
  await new Promise((r) => setTimeout(r, 3000));
  await page.waitForSelector("#password", { visible: true, timeout: 10000 });
  await page.type("#password", CONFIG.password, { delay: 30 });

  console.log("[4] Logging in...");
  await clickDivButton(page, "Login");
  await new Promise((r) => setTimeout(r, 5000));
  try { await page.waitForNavigation({ waitUntil: "networkidle2", timeout: 10000 }); } catch (_) {}
  await new Promise((r) => setTimeout(r, 5000));

  // Verify login actually succeeded by checking for a post-login element
  const loginSuccess = await page.evaluate(() => {
    const profileBtn = document.querySelector("#header-user-profile-btn-accessbility");
    if (profileBtn && profileBtn.offsetParent !== null) return true;
    // Fallback: check for any nav element that only appears after login
    const els = [...document.querySelectorAll("*")];
    const hasNav = els.some((e) => {
      const t = e.textContent.trim();
      return (t === "Home" || t === "Messages" || t === "Contacts") &&
             e.offsetParent !== null && e.getBoundingClientRect().x < 200;
    });
    return hasNav;
  });
  if (!loginSuccess) {
    throw new Error("Login failed — invalid credentials or session not established");
  }
  console.log("    Login complete.");

  // Dismiss onboarding popup
  const skipRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("div, span, a, button, p")];
    const skip = els.find((e) => e.textContent.trim() === "Skip" && e.offsetParent !== null);
    if (skip) { const r = skip.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (skipRect) await page.mouse.click(skipRect.x, skipRect.y);
  await new Promise((r) => setTimeout(r, 2000));
  await page.evaluate(() => {
    document.querySelectorAll(".fullscreenblocker, .popup-blocker, .popup").forEach((el) => el.style.display = "none");
  });
  await new Promise((r) => setTimeout(r, 2000));
}

// ============================================================
// STEP 2: ENABLE SOFTPHONE
// ============================================================
async function enableSoftphone(page) {
  console.log("\n--- STEP 2: Enable Softphone ---");

  const profileRect = await page.evaluate(() => {
    const el = document.querySelector("#header-user-profile-btn-accessbility") ||
               document.querySelector("#get-fucked");
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (profileRect) await page.mouse.click(profileRect.x, profileRect.y);
  await new Promise((r) => setTimeout(r, 4000));

  const softphoneState = await page.evaluate(() => {
    const toggle = document.querySelector(".softphone-toggle .toggle-outer");
    if (!toggle) return { found: false };
    return { found: true, isOn: toggle.classList.contains("toggle-on"), isOff: toggle.classList.contains("toggle-off") };
  });

  console.log("    Softphone state:", softphoneState.isOn ? "ON" : "OFF");

  if (!softphoneState.found) {
    console.log("    ERROR: Softphone toggle not found!");
    console.log("--- Softphone step FAILED ---\n");
    return false;
  }

  if (softphoneState.isOn) {
    console.log("    Already enabled.");
  } else {
    console.log("    Enabling softphone...");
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
    console.log("    Softphone after toggle:", newState);
    if (newState !== "ON") {
      console.log("--- Softphone step FAILED ---\n");
      return false;
    }
  }

  const greenTick = await page.evaluate(() => {
    const stat = document.querySelector(".desktop-user-status-popup .user-stat") ||
                 document.querySelector("#header-user-profile-btn-accessbility .user-stat");
    if (!stat) return { found: false };
    return { found: true, isGreen: stat.classList.contains("pres-stat-online") };
  });

  console.log("    Green tick:", greenTick.found && greenTick.isGreen ? "YES" : "NO");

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

  console.log("    Navigating to Contacts > Corporate...");
  const contactsRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Contacts" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (contactsRect) await page.mouse.click(contactsRect.x, contactsRect.y);
  await new Promise((r) => setTimeout(r, 3000));

  const corpRect = await page.evaluate(() => {
    const tab = document.querySelector("#tab-headerCorporate");
    if (tab) { const r = tab.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (corpRect) await page.mouse.click(corpRect.x, corpRect.y);
  await new Promise((r) => setTimeout(r, 4000));

  console.log("    Searching for 'Alok UCA'...");
  const searchRect = await page.evaluate(() => {
    const el = document.querySelector("#search-all");
    if (el && el.offsetParent !== null) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (!searchRect) {
    console.log("    ❌ Search field not found!");
    console.log("--- Step 3 DONE ---\n");
    return false;
  }
  await page.mouse.click(searchRect.x, searchRect.y);
  await new Promise((r) => setTimeout(r, 1000));
  await page.type("#search-all", "Alok UCA", { delay: 50 });
  await new Promise((r) => setTimeout(r, 5000));

  const alokStatus = await page.evaluate(() => {
    const contactEls = document.querySelectorAll(".contact-el-wrapper");
    for (const el of contactEls) {
      const name = el.querySelector(".first-line-primary");
      if (name && name.textContent.trim().includes("Alok UCA")) {
        const statusDot = el.querySelector(".user-stat");
        const firstLine = el.querySelector(".first-line-cont");
        let presenceClass = statusDot ? statusDot.className : "";
        let isOnline = presenceClass.includes("pres-stat-online");
        let statusString = "unknown";
        if (presenceClass.includes("pres-stat-online")) statusString = "ONLINE";
        else if (presenceClass.includes("pres-stat-offline")) statusString = "OFFLINE";
        else if (presenceClass.includes("pres-stat-dnd")) statusString = "DO NOT DISTURB";
        else if (presenceClass.includes("pres-stat-away")) statusString = "AWAY";
        const fullText = firstLine ? firstLine.textContent.trim() : "";
        const textStatus = fullText.replace("Alok UCA", "").replace("-", "").trim();
        return { found: true, name: "Alok UCA", status: statusString, textStatus, isOnline };
      }
    }
    const body = document.body.innerText;
    if (body.includes("Alok UCA")) {
      return { found: true, name: "Alok UCA", status: "CHECK_SCREENSHOT", isOnline: null };
    }
    return { found: false };
  });

  if (alokStatus.found) {
    console.log(`    Status: ${alokStatus.status} | Online: ${alokStatus.isOnline}`);
    if (alokStatus.isOnline) {
      console.log("    ✅ Alok UCA is ONLINE");
    } else {
      console.log("    ❌ Alok UCA is NOT online");
    }
  } else {
    console.log("    ❌ Alok UCA not found in contacts!");
  }

  console.log("--- Step 3 DONE ---\n");
  return alokStatus.found && alokStatus.isOnline;
}

// ============================================================
// STEP 4: MESSAGE ALOK UCA & CHECK DELIVERY
// ============================================================
async function messageAlokUCA(page) {
  console.log("--- STEP 4: Message Alok UCA ---");

  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 1000));
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 1000));
  await page.evaluate(() => {
    const search = document.querySelector("#search-all");
    if (search) { search.value = ""; search.dispatchEvent(new Event("input", { bubbles: true })); }
    const closeBtn = document.querySelector(".search-close, .clear-search, .search-clear");
    if (closeBtn) closeBtn.click();
  });
  await new Promise((r) => setTimeout(r, 2000));

  console.log("    Opening Messages > Alok UCA chat...");
  const msgRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Messages" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (!msgRect) {
    console.log("    ERROR: Messages nav not found!");
    console.log("--- Step 4 FAILED ---\n");
    return false;
  }
  await page.mouse.click(msgRect.x, msgRect.y);
  await new Promise((r) => setTimeout(r, 4000));

  const alokChatRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll(".contact-el-full-width-wrapper, .selectable-text")];
    const el = els.find((e) => e.textContent.includes("Alok UCA") && e.offsetParent !== null);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (!alokChatRect) {
    console.log("    ERROR: Alok UCA chat not found!");
    console.log("--- Step 4 FAILED ---\n");
    return false;
  }
  await page.mouse.click(alokChatRect.x, alokChatRect.y);
  await new Promise((r) => setTimeout(r, 3000));

  console.log("    Sending message...");
  const inputRect = await page.evaluate(() => {
    const el = document.querySelector("#text-area");
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (!inputRect) {
    console.log("    ERROR: Text input not found!");
    console.log("--- Step 4 FAILED ---\n");
    return false;
  }
  await page.mouse.click(inputRect.x, inputRect.y);
  await new Promise((r) => setTimeout(r, 1000));

  const testMessage = "Test message from NovaMind AI Agent - " + new Date().toLocaleTimeString();
  await page.keyboard.type(testMessage, { delay: 30 });
  await new Promise((r) => setTimeout(r, 1000));

  const sendRect = await page.evaluate(() => {
    const btn = document.querySelector(".send-button");
    if (btn) { const r = btn.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (sendRect) await page.mouse.click(sendRect.x, sendRect.y);
  await new Promise((r) => setTimeout(r, 5000));
  const deliveryCheck = await page.evaluate(() => {
    return { messageAppears: document.body.innerText.includes("Test message from NovaMind AI Agent") };
  });

  if (deliveryCheck.messageAppears) {
    console.log("    ✅ Message sent and visible in chat");
    console.log("--- Step 4 PASSED ---\n");
    return true;
  } else {
    console.log("    ❌ Message not found in chat");
    console.log("--- Step 4 FAILED ---\n");
    return false;
  }
}

// ============================================================
// STEP 5: CREATE STREAM, ADD ALOK, SEND MESSAGE, CHECK DELIVERY
// ============================================================
async function createStreamAndMessage(page) {
  console.log("--- STEP 5: Create Stream ---");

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

  // Click Messages
  console.log("    Opening Messages > Streams tab...");
  const msgRect = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Messages" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (msgRect) await page.mouse.click(msgRect.x, msgRect.y);
  await new Promise((r) => setTimeout(r, 3000));

  // Click Streams tab
  const streamRect = await page.evaluate(() => {
    const tab = document.querySelector("#tab-headerStreams") || document.querySelector("#tab-headerStream");
    if (tab && tab.offsetParent) { const r = tab.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => {
      const text = e.textContent.trim();
      return text.match(/^Streams?\d*$/) && e.offsetParent !== null && e.getBoundingClientRect().y < 200 &&
             e.getBoundingClientRect().height < 50;
    });
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (streamRect) await page.mouse.click(streamRect.x, streamRect.y);
  await new Promise((r) => setTimeout(r, 3000));

  // Click compose icon to open New Stream page
  console.log("    Opening New Stream form...");
  const pencilBtn = await page.evaluate(() => {
    const el = document.querySelector("#composeDiv") || document.querySelector(".compose-logo");
    if (el && el.offsetParent) {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  });
  if (pencilBtn) {
    await page.mouse.click(pencilBtn.x, pencilBtn.y);
  } else {
    console.log("    ERROR: Compose button not found!");
    console.log("--- Step 5 FAILED ---\n");
    return false;
  }
  await new Promise((r) => setTimeout(r, 4000));

  // Enter stream name
  const streamName = "NovaMind-Test-" + Date.now();
  console.log("    Stream name:", streamName);
  const nameInput = await page.evaluate(() => {
    const el = document.querySelector("#stream-Name");
    if (el && el.offsetParent) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    // Fallback: first input in right panel
    const inputs = [...document.querySelectorAll("input")].filter((i) => i.offsetParent !== null && i.getBoundingClientRect().x > 750 && i.id !== "search-all");
    if (inputs.length > 0) { const r = inputs[0].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (nameInput) {
    await page.mouse.click(nameInput.x, nameInput.y);
    await new Promise((r) => setTimeout(r, 500));
    await page.keyboard.type(streamName, { delay: 30 });
    await new Promise((r) => setTimeout(r, 1000));
  } else {
    console.log("    ERROR: Stream name input not found!");
    console.log("--- Step 5 FAILED ---\n");
    return false;
  }

  // Click "Add Participants"
  console.log("    Adding Alok UCA as participant...");
  const addBtn = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="Add Participants"]') ||
               document.querySelector(".button-add.tappable") ||
               document.querySelector(".button-add");
    if (el && el.offsetParent) {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  });
  if (addBtn) {
    await page.mouse.click(addBtn.x, addBtn.y);
  } else {
    console.log("    ERROR: Add Participants button not found!");
    console.log("--- Step 5 FAILED ---\n");
    return false;
  }
  await new Promise((r) => setTimeout(r, 3000));

  // Search for Alok in contact picker
  const contactSearch = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll("input, textarea")].filter((i) => {
      const r = i.getBoundingClientRect();
      return i.offsetParent !== null && r.x > 750 && i.id !== "search-all" && i.id !== "stream-Name";
    });
    const searchInput = inputs.find((i) => String(i.placeholder || "").toLowerCase().includes("search")) || inputs[0];
    if (searchInput) { const r = searchInput.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (contactSearch) {
    await page.mouse.click(contactSearch.x, contactSearch.y);
    await new Promise((r) => setTimeout(r, 500));
    await page.keyboard.type("Alok", { delay: 50 });
    await new Promise((r) => setTimeout(r, 3000));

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
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      return null;
    });
    if (alokResult) {
      await page.mouse.click(alokResult.x, alokResult.y);
    } else {
      await page.keyboard.press("Enter");
    }
  } else {
    console.log("    ERROR: Contact search not found!");
    console.log("--- Step 5 FAILED ---\n");
    return false;
  }
  await new Promise((r) => setTimeout(r, 2000));

  // Click Done to confirm participant selection
  const selectDoneBtn = await page.evaluate(() => {
    const els = [...document.querySelectorAll("div.button-middle")];
    const el = els.find((e) => e.textContent.trim() === "Done" && e.offsetParent !== null);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (selectDoneBtn) {
    await page.mouse.click(selectDoneBtn.x, selectDoneBtn.y);
    await new Promise((r) => setTimeout(r, 2000));
  }

  // Click Create
  console.log("    Creating stream...");
  const createBtn = await page.evaluate(() => {
    const els = [...document.querySelectorAll("div.button-middle, button, [role='button'], .tappable, div")];
    const el = els.find((e) => {
      const text = e.textContent.trim();
      return (text === "Create" || text === "Create Stream") && e.offsetParent !== null;
    });
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (createBtn) {
    await page.mouse.click(createBtn.x, createBtn.y);
  } else {
    try { await clickDivButton(page, "Create"); } catch (_) {
      console.log("    ERROR: Create button not found!");
      console.log("--- Step 5 FAILED ---\n");
      return false;
    }
  }
  await new Promise((r) => setTimeout(r, 5000));
  // Send message in the stream
  console.log("    Sending message in stream...");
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

  const sendRect = await page.evaluate(() => {
    const btn = document.querySelector(".send-button, .send-btn, [aria-label='Send']");
    if (btn && btn.offsetParent) { const r = btn.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (sendRect) {
    await page.mouse.click(sendRect.x, sendRect.y);
  } else {
    await page.keyboard.press("Enter");
  }
  await new Promise((r) => setTimeout(r, 5000));
  const deliveryCheck = await page.evaluate(() => {
    return { messageAppears: document.body.innerText.includes("Test stream message from NovaMind AI Agent") };
  });

  if (deliveryCheck.messageAppears) {
    console.log("    ✅ Stream created, message sent and delivered");
    console.log("--- Step 5 PASSED ---\n");
    return true;
  } else {
    console.log("    ❌ Message not found in stream");
    console.log("--- Step 5 FAILED ---\n");
    return false;
  }
}

// ============================================================
// STEP 6: CALL ALOK UCA - CHECK PICKUP, WAIT 5s, HANG UP
// ============================================================
async function callAlokUCA(page) {
  console.log("--- STEP 6: Call Alok UCA ---");

  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 500));
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => {
    const search = document.querySelector("#search-all");
    if (search) { search.value = ""; search.blur(); search.dispatchEvent(new Event("input", { bubbles: true })); }
    document.querySelectorAll(".fullscreenblocker, .popup-blocker").forEach((el) => el.style.display = "none");
  });

  // Navigate Home > Messages for clean state
  const homeNav = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Home" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (homeNav) await page.mouse.click(homeNav.x, homeNav.y);
  await new Promise((r) => setTimeout(r, 2000));

  console.log("    Navigating to Messages...");
  const msgNav = await page.evaluate(() => {
    const els = [...document.querySelectorAll("*")];
    const el = els.find((e) => e.textContent.trim() === "Messages" && e.offsetParent !== null && e.getBoundingClientRect().x < 200);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (msgNav) await page.mouse.click(msgNav.x, msgNav.y);
  await new Promise((r) => setTimeout(r, 3000));

  // Hover over Alok UCA to reveal call button
  console.log("    Initiating call to Alok UCA...");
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

  const callBtn = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="Call 18171"]') || document.querySelector(".quicklaunch-btn.btn0");
    if (el && el.offsetParent) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });

  if (callBtn) {
    await page.mouse.click(callBtn.x, callBtn.y);
  } else {
    console.log("    ERROR: Call button not found!");
    console.log("--- Step 6 FAILED ---\n");
    return false;
  }
  await new Promise((r) => setTimeout(r, 2000));

  // Wait up to 25s for pickup
  console.log("    Waiting for pickup (max 25s)...");
  let pickedUp = false;
  let callStarted = false;
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const sec = i + 1;
    const state = await page.evaluate(() => {
      const body = document.body.innerText;
      const incallDiv = document.querySelector(".incallDiv");
      return {
        isDialing: body.includes("Dialing..."),
        isRinging: body.includes("Ringing"),
        isConnected: body.includes("Call duration") || body.includes("Call connected"),
        isDeclined: body.includes("Declined") || body.includes("Rejected") || body.includes("Busy") || body.includes("User busy"),
        callEnded: body.includes("Call ended"),
        hasIncallDiv: !!incallDiv,
      };
    });

    if (state.isDialing || state.isRinging || state.hasIncallDiv) callStarted = true;

    if (state.isDeclined) { console.log(`    [${sec}s] DECLINED`); break; }
    if (state.isConnected) { console.log(`    [${sec}s] CONNECTED`); pickedUp = true; break; }
    if (callStarted && state.callEnded) { console.log(`    [${sec}s] Call ended`); break; }
    if (state.isRinging) { console.log(`    [${sec}s] Ringing...`); }
    else if (state.isDialing) { console.log(`    [${sec}s] Dialing...`); }
  }

  if (!pickedUp) {
    console.log("    ❌ Call was NOT picked up");
    // Try to end the call
    const endBtn = await page.evaluate(() => {
      const el = document.querySelector('.inbound-btn-decline') ||
                 document.querySelector('[aria-label="Outgoing Call End Call"]') ||
                 document.querySelector('.incall-end-btn.tappable');
      if (el) { const r = el.getBoundingClientRect(); if (r.width > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
      return null;
    });
    if (endBtn) await page.mouse.click(endBtn.x, endBtn.y);
    await new Promise((r) => setTimeout(r, 2000));
    console.log("--- Step 6 FAILED ---\n");
    return false;
  }

  // Inject TTS audio into the call
  console.log("    Injecting TTS audio...");
  await page.evaluate(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const newTrack = stream.getAudioTracks()[0];
      const pcs = window.__rtcPeerConnections || [];
      for (const pc of pcs) {
        for (const sender of pc.getSenders()) {
          if (sender.track && sender.track.kind === "audio") await sender.replaceTrack(newTrack);
        }
      }
    } catch (_) {}
  });

  // Hold for 5 seconds
  console.log("    Holding call for 5s...");
  let callDropped = false;
  for (let i = 1; i <= 5; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const stillActive = await page.evaluate(() => {
      const body = document.body.innerText;
      const isDeclined = body.includes("Declined") || body.includes("Rejected") || body.includes("Busy");
      const callEnded = body.includes("Call ended") || isDeclined;
      const isConnected = body.includes("Call duration") || body.includes("Call connected");
      return { isConnected, callEnded, isDeclined };
    });
    if (stillActive.isDeclined || (stillActive.callEnded && !stillActive.isConnected)) {
      console.log(`    [${i}s/5s] Call dropped`);
      callDropped = true;
      break;
    }
  }

  if (callDropped) {
    console.log("    ❌ Call dropped before 5s hold");
    console.log("--- Step 6 FAILED ---\n");
    return false;
  }

  // Hang up
  console.log("    Hanging up...");
  const endBtn = await page.evaluate(() => {
    const el = document.querySelector(".incall-end-btn.tappable") || document.querySelector('[aria-label="End Call"]');
    if (el) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    return null;
  });
  if (endBtn) await page.mouse.click(endBtn.x, endBtn.y);
  await new Promise((r) => setTimeout(r, 3000));
  console.log("    ✅ Call picked up, held 5s, hung up");
  console.log("--- Step 6 PASSED ---\n");
  return true;
}

// ============================================================
// MAIN
// ============================================================
(async () => {
  if (!CONFIG.email || !CONFIG.password) {
    console.error("ERROR: Email and password are required. Set BOT_EMAIL and BOT_PASSWORD environment variables or use the dashboard.");
    process.exit(1);
  }

  generateTTSAudio();

  const browser = await puppeteer.launch({
    headless: CONFIG.headless,
    slowMo: CONFIG.slowMo,
    protocolTimeout: 180000,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--ignore-certificate-errors", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${TTS_AUDIO_PATH}`],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 768 });
  await page.setBypassCSP(true);

  const context = browser.defaultBrowserContext();
  const origin = new URL(CONFIG.url).origin;
  await context.overridePermissions(origin, ["microphone"]);

  // Hook RTCPeerConnection for TTS audio injection during calls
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
    await login(page);
    const softphoneOk = await enableSoftphone(page);
    const alokOk = await checkAlokOnlineStatus(page);
    const msgOk = await messageAlokUCA(page);
    const streamOk = await createStreamAndMessage(page);
    const callOk = await callAlokUCA(page);

    console.log("=============================");
    console.log("  RESULTS SUMMARY");
    console.log("=============================");
    console.log(`  Step 1 (Login):       PASSED`);
    console.log(`  Step 2 (Softphone):   ${softphoneOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 3 (Alok Online): ${alokOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 4 (Message):     ${msgOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 5 (Stream):      ${streamOk ? "PASSED" : "FAILED"}`);
    console.log(`  Step 6 (Call):        ${callOk ? "PASSED" : "FAILED"}`);
    console.log("=============================\n");

    await browser.close();
    process.exit(softphoneOk && msgOk && streamOk && callOk ? 0 : 1);
  } catch (err) {
    console.error("Error:", err.message);
    try { await browser.close(); } catch (_) {}
    process.exit(1);
  }
})();
