// ==========================================
// SSC PrepX 2.0 - AUTHENTICATION SYSTEM
// FIRESTORE PROFILE VERIFICATION + ANDROID FCM
// ==========================================

import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  updateProfile,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  GoogleAuthProvider,
  signInWithPopup,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

import {
  doc,
  setDoc,
  getDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

// ==========================================
// AUTH INITIALIZATION
// ==========================================

export const authReady = setPersistence(auth, browserLocalPersistence);

let registrationInProgress = false;
const userDocumentPromises = new Map();
let serverSessionUid = "";
let serverSessionPromise = null;

// Firebase browser login ko server-verified HttpOnly session cookie mein exchange karo.
// Static HTML ko server-side protect karne ke liye ye cookie zaroori hai.
async function ensureServerSession(user) {
  if (!user) throw Object.assign(new Error("server/session-unavailable"), { code: "server/session-unavailable" });
  if (serverSessionUid === user.uid && serverSessionPromise) {
    return serverSessionPromise;
  }

  const task = (async () => {
    // Refresh/page revisit par valid cookie ko reuse karo; purane auth_time se naya cookie mat banao.
    const existingResponse = await fetch("/api/session", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store"
    }).catch(() => null);
    if (existingResponse && existingResponse.ok) {
      const existing = await existingResponse.json().catch(() => ({}));
      if (existing.ok && existing.uid === user.uid) return true;
    }

    const idToken = await user.getIdToken();
    const response = await fetch("/api/session", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      throw Object.assign(new Error("server/session-unavailable"), { code: "server/session-unavailable" });
    }
    return true;
  })();

  serverSessionUid = user.uid;
  serverSessionPromise = task;
  try {
    return await task;
  } catch (error) {
    serverSessionUid = "";
    serverSessionPromise = null;
    throw error;
  }
}

// ==========================================
// CREATE + VERIFY USER DOCUMENT IF MISSING
// ==========================================

function ensureUserDocument(user, profile = {}) {
  if (!user) {
    return Promise.reject(new Error("No authenticated user"));
  }

  const uid = user.uid;

  if (userDocumentPromises.has(uid)) {
    return userDocumentPromises.get(uid);
  }

  const task = (async () => {
    const userRef = doc(db, "users", uid);
    let userSnap = await getDoc(userRef);

    // Existing student/admin profile ko overwrite nahi karna.
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid,
        name: profile.name || user.displayName || "",
        username: profile.username || "",
        email: user.email || "",
        phone: profile.phone || user.phoneNumber || "",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        role: "student",
        isActive: true
      });

      // Firestore write ke baad document verify karo.
      userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        throw new Error("firestore/profile-not-created");
      }
    }

    return userSnap.data();
  })();

  userDocumentPromises.set(uid, task);

  return task.finally(() => {
    if (userDocumentPromises.get(uid) === task) {
      userDocumentPromises.delete(uid);
    }
  });
}

// ==========================================
// ANDROID FCM TOKEN SAVE
// ==========================================

async function saveAndroidFCMToken(user) {
  try {
    if (!user) return;

    if (
      !window.AndroidFcm ||
      typeof window.AndroidFcm.getToken !== "function"
    ) {
      return;
    }

    const token = window.AndroidFcm.getToken();

    if (!token || typeof token !== "string") return;

    const tokenRef = doc(db, "users", user.uid, "deviceTokens", "android");

    await setDoc(tokenRef, {
      token,
      platform: "android",
      updatedAt: serverTimestamp()
    });

    console.log("Android FCM token saved successfully.");
  } catch (error) {
    console.error("FCM Token Save Error:", error);
  }
}

// ==========================================
// EMAIL LOGIN + PROFILE REPAIR
// ==========================================

export async function loginWithEmail(email, password) {
  try {
    await authReady;

    const result = await signInWithEmailAndPassword(
      auth,
      email.trim(),
      password
    );

    await ensureUserDocument(result.user);
    await saveAndroidFCMToken(result.user);
    await ensureServerSession(result.user);

    return {
      success: true,
      user: result.user,
      profileVerified: true
    };
  } catch (error) {
    console.error("Email Login / Profile Error:", error);

    return {
      success: false,
      error: error.code,
      message: error.message === "firestore/profile-not-created"
        ? "User profile Firestore mein verify nahi hui. Dobara try karein."
        : getAuthErrorMessage(error.code)
    };
  }
}

// ==========================================
// EMAIL REGISTER + PROFILE VERIFICATION
// ==========================================

export async function registerWithEmail(
  name,
  email,
  password,
  profile = {}
) {
  let createdUser = null;

  try {
    await authReady;
    registrationInProgress = true;

    const result = await createUserWithEmailAndPassword(
      auth,
      email.trim(),
      password
    );

    createdUser = result.user;

    if (name && name.trim()) {
      await updateProfile(createdUser, {
        displayName: name.trim()
      });
    }

    await ensureUserDocument(createdUser, {
      name: name ? name.trim() : "",
      username: profile.username
        ? profile.username.trim().toLowerCase()
        : "",
      phone: profile.phone ? profile.phone.trim() : ""
    });

    registrationInProgress = false;

    // FCM failure registration ko fail nahi karegi.
    await saveAndroidFCMToken(createdUser);
    await ensureServerSession(createdUser);

    return {
      success: true,
      user: createdUser,
      profileVerified: true
    };
  } catch (error) {
    console.error("Registration Error:", error);

    return {
      success: false,
      error: error.code,
      accountCreated: !!createdUser,
      message: createdUser
        ? (error.code === "server/session-unavailable"
            ? "Account ban gaya hai, lekin secure website session start nahi hua. Dobara Login karke try karein."
            : "Firebase account ban gaya hai, lekin Firestore profile verify nahi hui. Dobara Login karke repair karein. Error: " +
              (error.message || error.code || "unknown"))
        : getAuthErrorMessage(error.code)
    };
  } finally {
    registrationInProgress = false;
  }
}

// ==========================================
// FORGOT PASSWORD
// ==========================================

export async function resetPassword(email) {
  try {
    await authReady;
    await sendPasswordResetEmail(auth, email.trim());

    return {
      success: true,
      message: "Password reset email भेज दिया गया है।"
    };
  } catch (error) {
    console.error("Password Reset Error:", error);

    return {
      success: false,
      error: error.code,
      message: getAuthErrorMessage(error.code)
    };
  }
}

// ==========================================
// GOOGLE LOGIN + PROFILE REPAIR
// ==========================================

export async function loginWithGoogle() {
  try {
    await authReady;

    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);

    await ensureUserDocument(result.user);
    await saveAndroidFCMToken(result.user);
    await ensureServerSession(result.user);

    return {
      success: true,
      user: result.user,
      profileVerified: true
    };
  } catch (error) {
    console.error("Google Login Error:", error);

    return {
      success: false,
      error: error.code,
      message: getAuthErrorMessage(error.code)
    };
  }
}

// ==========================================
// RECAPTCHA
// ==========================================

export function setupRecaptcha(containerId) {
  try {
    if (window.recaptchaVerifier) {
      try {
        window.recaptchaVerifier.clear();
      } catch (e) {}

      window.recaptchaVerifier = null;
    }

    window.recaptchaVerifier = new RecaptchaVerifier(
      auth,
      containerId,
      {
        size: "invisible",
        callback: () => {
          console.log("reCAPTCHA verified");
        },
        "expired-callback": () => {
          console.log("reCAPTCHA expired");
        }
      }
    );

    return window.recaptchaVerifier;
  } catch (error) {
    console.error("reCAPTCHA Setup Error:", error);
    window.lastRecaptchaError = error;
    return null;
  }
}

// ==========================================
// SEND MOBILE OTP
// ==========================================

export async function sendMobileOTP(phoneNumber, containerId) {
  try {
    await authReady;

    const appVerifier = setupRecaptcha(containerId);

    if (!appVerifier) {
      const error = window.lastRecaptchaError;

      return {
        success: false,
        error: error?.code || "recaptcha-setup-failed",
        message:
          "reCAPTCHA setup नहीं हो पाया। [" +
          (error?.code || error?.message || "unknown") +
          "]"
      };
    }

    const confirmationResult = await signInWithPhoneNumber(
      auth,
      phoneNumber,
      appVerifier
    );

    window.confirmationResult = confirmationResult;

    return {
      success: true,
      message: "OTP successfully भेज दिया गया है।"
    };
  } catch (error) {
    console.error("Mobile OTP Error:", error);

    if (window.recaptchaVerifier) {
      try {
        window.recaptchaVerifier.clear();
      } catch (e) {}

      window.recaptchaVerifier = null;
    }

    return {
      success: false,
      error: error.code,
      message:
        getAuthErrorMessage(error.code) +
        " [" + (error.code || error.message) + "]"
    };
  }
}

// ==========================================
// VERIFY MOBILE OTP + PROFILE
// ==========================================

export async function verifyMobileOTP(otp) {
  try {
    await authReady;

    if (!window.confirmationResult) {
      return {
        success: false,
        message: "पहले OTP भेजें।"
      };
    }

    const result = await window.confirmationResult.confirm(otp.trim());

    await ensureUserDocument(result.user);
    await saveAndroidFCMToken(result.user);
    await ensureServerSession(result.user);

    return {
      success: true,
      user: result.user,
      profileVerified: true
    };
  } catch (error) {
    console.error("OTP Verification Error:", error);

    return {
      success: false,
      error: error.code,
      message: getAuthErrorMessage(error.code)
    };
  }
}

// ==========================================
// LOGOUT
// ==========================================

export async function logoutUser() {
  try {
    await authReady;

    const user = auth.currentUser;

    if (user) {
      try {
        const tokenRef = doc(db, "users", user.uid, "deviceTokens", "android");
        await deleteDoc(tokenRef);
      } catch (tokenError) {
        console.error("FCM Token Delete Error:", tokenError);
      }
    }

    const sessionResponse = await fetch("/api/session", {
      method: "DELETE",
      credentials: "same-origin"
    });
    if (!sessionResponse.ok) {
      throw Object.assign(new Error("server/session-clear-failed"), { code: "server/session-clear-failed" });
    }
    serverSessionUid = "";
    serverSessionPromise = null;
    await signOut(auth);

    return { success: true };
  } catch (error) {
    console.error("Logout Error:", error);

    return {
      success: false,
      error: error.code,
      message: getAuthErrorMessage(error.code)
    };
  }
}

// ==========================================
// AUTH STATE + PROFILE VERIFICATION
// ==========================================

export function watchAuthState(callback) {
  return onAuthStateChanged(auth, async (user) => {
    if (user && user.isAnonymous) {
      try {
        await signOut(auth);
      } catch (e) {
        console.warn("Anonymous session cleanup failed:", e);
      }

      callback(null);
      return;
    }

    // Registration screen ko auth listener se redirect nahi karna.
    if (registrationInProgress) {
      return;
    }

    if (user) {
      try {
        await authReady;
        await ensureUserDocument(user);
        await saveAndroidFCMToken(user);
        await ensureServerSession(user);

        callback(user);
      } catch (error) {
        console.error("User Profile Verification Failed:", error);

        // Profile verify nahi hui to Home callback nahi chalega.
        callback(null);
      }

      return;
    }

    callback(null);
  });
}

// ==========================================
// ANDROID FCM TOKEN READY EVENT
// ==========================================

window.addEventListener("ssc-fcm-token-ready", async () => {
  try {
    await authReady;

    if (registrationInProgress) return;

    const user = auth.currentUser;

    if (user) {
      await ensureUserDocument(user);
      await saveAndroidFCMToken(user);
    }
  } catch (error) {
    console.error("FCM Token Ready Event Error:", error);
  }
});

// ==========================================
// CURRENT USER
// ==========================================

export function getCurrentUser() {
  return auth.currentUser;
}

// ==========================================
// FIREBASE ERROR MESSAGES
// ==========================================

function getAuthErrorMessage(code) {
  switch (code) {
    case "auth/invalid-email":
      return "Email address सही नहीं है।";
    case "auth/user-not-found":
      return "इस Email से कोई account नहीं मिला।";
    case "auth/wrong-password":
      return "Password गलत है।";
    case "auth/invalid-credential":
      return "Email या Password गलत है।";
    case "auth/email-already-in-use":
      return "यह Email पहले से registered है।";
    case "auth/weak-password":
      return "Password कम से कम 6 characters का रखें।";
    case "auth/too-many-requests":
      return "बहुत ज्यादा attempts हो गए हैं। थोड़ी देर बाद try करें।";
    case "auth/invalid-phone-number":
      return "Mobile number सही format में डालें।";
    case "auth/missing-phone-number":
      return "Mobile number डालें।";
    case "auth/invalid-verification-code":
      return "OTP गलत है।";
    case "auth/code-expired":
      return "OTP expire हो गया है। नया OTP लें।";
    case "auth/quota-exceeded":
      return "OTP quota समाप्त हो गया है।";
    case "auth/captcha-check-failed":
      return "reCAPTCHA check fail हो गया। Page refresh करके try करें।";
    case "auth/invalid-app-credential":
      return "App verification fail हुआ।";
    case "auth/unauthorized-domain":
      return "यह domain Firebase में authorized नहीं है।";
    case "auth/billing-not-enabled":
      return "Phone login के लिए Firebase billing enable करनी होगी।";
    case "auth/internal-error":
      return "Firebase में internal error आया।";
    case "auth/popup-closed-by-user":
      return "Google Login popup बंद कर दिया गया।";
    case "auth/popup-blocked":
      return "Google Login popup browser ने block कर दिया।";
    case "auth/operation-not-allowed":
      return "यह Login method Firebase में अभी enabled नहीं है।";
    case "auth/network-request-failed":
      return "Internet connection check करें।";
    case "permission-denied":
    case "firestore/permission-denied":
      return "Firestore permission नहीं मिली।";
    case "unavailable":
      return "Firebase service अभी उपलब्ध नहीं है।";
    case "server/session-unavailable":
      return "Secure login session नहीं बन पाया। Vercel Firebase Admin setup check करें और दोबारा try करें।";
    case "server/session-clear-failed":
      return "Secure logout पूरा नहीं हुआ। Internet check करके दोबारा try करें।";
    default:
      return "Login में समस्या हुई। कृपया दोबारा try करें।";
  }
}
