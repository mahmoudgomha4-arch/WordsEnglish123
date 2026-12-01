// ===== إعدادات WordFlow (عدّل هنا بدون أي بناء) =====
window.WF_CONFIG = {
  firebase: {
    apiKey: "AIzaSyDAlxjmWzcM8NC2PsLVOX7qN4PHGJjMJ0Q",
    authDomain: "wordsenglish-89d12.firebaseapp.com",
    projectId: "wordsenglish-89d12",
    storageBucket: "wordsenglish-89d12.firebasestorage.app",
    messagingSenderId: "1065281400683",
    appId: "1:1065281400683:web:f28ac180cccf6663f3262e",
    // مهم: انسخ الرابط الحقيقي من Firebase Console ← Realtime Database (فوق الجدول). ممكن يكون بمنطقة مختلفة.
    databaseURL: "https://wordsenglish-89d12-default-rtdb.firebaseio.com"
  },
  // لما الاسم ده يتكتب في خانة الاسم يظهر زرار "دخول الأدمن"
  adminName: 'محمود محمد محمود جمعة',
  // true = كلمة سر الطالب تتخزن ويشوفها الأدمن ويعيد تعيينها. false = أمان أعلى
  savePlainPw: true,
  groups: ['6:00 صباحًا','2:00 ظهرًا','3:00 عصرًا','4:00 عصرًا','5:30 مساءً'],
  recovery: {
    salt: 'wordflow-khadija-v1',
    questions: ['ما هي كلمة سر اللابتوب؟','ما أكثر أكلة تفعلها؟','ما اسم جدك أبو أمك؟'],
    hashes: [
      '630cc1f6880f551834599ce17c018a120fdee7b715fe010dffea5c23c2bec3b6',
      '4d5ad06a7ddfd7b2ed86f434c143241d72467d434e96ae05521a22d1c740dd9e',
      '83ab44ab91a107c94758c9b521d5320d4dfb3b836bb36e18a7a8358a62f603b7'
    ]
  },
  geminiModel: 'gemini-3.5-flash',
  geminiFast: 'gemini-3.5-flash-lite',
  geminiFallbacks: ['gemini-3.8-flash']
};
