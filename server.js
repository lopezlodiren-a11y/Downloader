const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');
const admin = require('firebase-admin');
require('dotenv').config();

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT 
  ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT) 
  : require('./firebase-service-account.json');

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET
});

const db = admin.firestore();
const bucket = admin.storage().bucket();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/download', async (req, res) => {
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'Walang ibinigay na URL link.' });
  }

  try {
    const fileName = path.basename(new URL(url).pathname) || `download-${Date.now()}`;

    const response = await axios({
      url,
      method: 'GET',
      responseType: 'stream'
    });

    const fileUpload = bucket.file(`downloads/${Date.now()}-${fileName}`);
    const blobStream = fileUpload.createWriteStream({
      metadata: {
        contentType: response.headers['content-type'] || 'application/octet-stream'
      }
    });

    blobStream.on('error', (error) => {
      console.error(error);
      res.status(500).json({ error: 'Nabigo ang pag-upload sa cloud storage.' });
    });

    blobStream.on('finish', async () => {
      await fileUpload.makePublic();
      const publicUrl = `https://storage.googleapis.com/${bucket.name}/${fileUpload.name}`;

      const docRef = await db.collection('downloads').add({
        fileName,
        sourceUrl: url,
        cloudUrl: publicUrl,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        status: 'Completed'
      });

      res.json({ 
        success: true, 
        message: 'Matagumpay na na-download at na-save sa Cloud!',
        file: { id: docRef.id, fileName, cloudUrl: publicUrl }
      });
    });

    response.data.pipe(blobStream);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'May nangyaring error sa pagproseso ng link.' });
  }
});

app.get('/api/files', async (req, res) => {
  try {
    const snapshot = await db.collection('downloads').orderBy('createdAt', 'desc').get();
    const files = [];
    snapshot.forEach(doc => {
      files.push({ id: doc.id, ...doc.data() });
    });
    res.json(files);
  } catch (err) {
    res.status(500).json({ error: 'Hindi makuha ang talaan ng mga files.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});