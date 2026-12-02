
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");

// Initialize Firebase Admin
admin.initializeApp();

const db = admin.firestore();

// Automatically delete leaderboard records
// when a Firebase Authentication user is deleted.
exports.cleanupDeletedStudentLeaderboard =
  functions.auth.user().onDelete(async (user) => {

    const uid = user.uid;

    console.log("Leaderboard cleanup started:", uid);

    const snapshot = await db.collection("testBoard")
      .where("uid", "==", uid)
      .get();

    if (snapshot.empty) {
      console.log("No leaderboard records found:", uid);
      return null;
    }

    let batch = db.batch();
    let count = 0;
    let deleted = 0;

    for (const document of snapshot.docs) {
      batch.delete(document.ref);
      count++;
      deleted++;

      // Firestore batch limit: 500 operations
      if (count === 500) {
        await batch.commit();
        batch = db.batch();
        count = 0;
      }
    }

    if (count > 0) {
      await batch.commit();
    }

    console.log("Leaderboard cleanup completed:", {
      uid,
      deleted
    });

    return null;
  });
