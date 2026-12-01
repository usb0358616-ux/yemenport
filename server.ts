import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});

const app = express();
app.use(express.json({ limit: '150mb' }));
app.use(express.urlencoded({ limit: '150mb', extended: true }));

// Lazy-initialize GoogleGenAI server-side client so dev server starts cleanly even if GEMINI_API_KEY is not yet set
let cachedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!cachedAiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

async function callGeminiWithRetry(params: Parameters<GoogleGenAI['models']['generateContent']>[0], maxAttempts = 3) {
  let lastError: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await getAiClient().models.generateContent(params);
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '');
      const status = err?.status || (msg.includes('503') ? 503 : msg.includes('429') ? 429 : 500);
      const isTransient = status === 503 || msg.includes('UNAVAILABLE') || msg.includes('high demand') || msg.includes('temporarily');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: process.env.NODE_ENV || 'development' });
});

// 1. OCR Extraction Endpoint for Passport & Document Images
app.post('/api/gemini/extract-image', async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body;
    if (!imageBase64) {
      return res.status(400).json({ error: 'No image data provided' });
    }

    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

    const response = await callGeminiWithRetry({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text: `اقرأ هذه الصورة لوثيقة سفر أو جواز سفر (يمني أو عربي أو أجنبي) بدقة تامة. استخرج الاسم العربي الكامل (بدمج حقل الاسم + حقل اللقب إن وُجدا منفصلين)، والاسم الإنجليزي، ورقم الجواز، والجنسية، وتاريخ الميلاد، وتاريخ الإصدار، وتاريخ الانتهاء بصيغة YYYY-MM-DD، ومحل الميلاد، وجهة الإصدار، والمهنة، والجنس.`,
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            firstName: { type: Type.STRING },
            secondName: { type: Type.STRING },
            thirdName: { type: Type.STRING },
            fourthName: { type: Type.STRING },
            lastName: { type: Type.STRING },
            fullName: { type: Type.STRING },
            passportName: { type: Type.STRING },
            passportNumber: { type: Type.STRING },
            idNumber: { type: Type.STRING },
            nationality: { type: Type.STRING },
            gender: { type: Type.STRING },
            dateOfBirth: { type: Type.STRING },
            governorate: { type: Type.STRING },
            profession: { type: Type.STRING },
            placeOfIssue: { type: Type.STRING },
            issueDate: { type: Type.STRING },
            expiryDate: { type: Type.STRING },
            visaType: { type: Type.STRING },
            additionalInfo: { type: Type.STRING },
          },
        },
      },
    });

    const jsonText = response.text || '{}';
    const parsed = JSON.parse(jsonText);
    res.json({ success: true, data: parsed });
  } catch (error: any) {
    console.error('Gemini OCR Error:', error);
    const msg = String(error?.message || '');
    const status = msg.includes('429') || error.status === 429 ? 429 : (msg.includes('503') || error.status === 503 ? 503 : 500);
    res.status(status).json({ success: false, error: msg || 'Failed to extract text from image' });
  }
});

// 1b. Advanced Sovereign Document Image Analyzer Endpoint (Passport vs Seizure Memo)
app.post('/api/gemini/analyze-document-image', async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body;
    if (!imageBase64) {
      return res.status(400).json({ success: false, error: 'No image data provided' });
    }

    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
    const prompt = `أنت خبير متقدم في قراءة وتحليل وثائق السفر والهويات ومحاضر الضبط والمذكرات والطلبات والتصاريح والتأشيرات وسندات مكاتب السفر المكتوبة بخط اليد أو المطبوعة (اليمنية والعربية والأجنبية).
حلل هذه الصورة بدقة تامة واستخرج كل البيانات المطبوعة أو المكتوبة بخط اليد باللغتين العربية والإنجليزية ومن سطر الـ MRZ أسفل الجواز إن وُجد:
1. حدد docType بدقة من القيم الآتية:
   - "passport": جواز سفر (يمني أو أجنبي مثل بنجلاديش، إلخ)
   - "id_card": بطاقة هوية وطنية / شخصية / بطاقة إقامة
   - "visa": تأشيرة سفر أو إقامة (مثل تأشيرة السعودية KSA VISA المطبوعة)
   - "agency_voucher": سند أو إيصال مكتب سفريات وسياحة (مثل سند مكتب الحجر الأسود للسفريات)
   - "agency_handover_memo": مذكرة رسمية أو خطاب طلب تسليم جوازات سفر من مكتب/وكالة سفر (مثل مكتب ابن خلدون للسفريات)
   - "handover_declaration": إقرار استلام جواز باليد موقّع أو مبصوم على صورة الوثيقة ("أنا فلان استلمت الجواز الأصل بصفتي الأخ/ابن الأخ")
   - "seizure_memo": محضر ضبط جوازات سفر / مضبوطات (مثل محضر نقطة يسلح أو قطاع الأمن والاستخبارات - شعبة النقل والمنافذ، سواء لجوازات يمنية أو أجنبية مثل بنجلاديش)
   - "movement_permit": تصريح تنقل أو مرور أو أمر مهمة لوفد أو مركبة
   - "official_memo": مذكرة رسمية أو خطاب طلب إداري عام
   - "handwritten_memo": مذكرة أو ورقة مكتوبة بخط اليد
   - "handwritten_list": كشف أو جدول متعدد الأشخاص
2. حدد isHandwritten: true إذا كان جزء أو كل النص في الصورة مكتوباً بخط اليد، مع تفريغ النص المقروء كاملاً في rawTranscribedText.
3. قواعد عدم تلفيق البيانات (صارمة للغاية):
   - يُمنع منعاً باتاً اختراع أو تخمين أي رقم جواز أو بطاقة؛ إذا لم يوجد رقم جواز/هوية مقروء بوضوح في الصورة فاترك idNumber و passportNumber فارغين "".
   - يُمنع منعاً باتاً وضع أي أرقام، تواريخ، صفات حالة ("مؤشر"، "مرتجع"، "ساري"، "ممنوع"، "مسموح"، "مضبوط")، عبارات تسليم ("استلمت الجوازين"، "بدون تصريح"، "للتحري")، أسماء مكاتب/وكالات، مهن، أو عناوين مدن داخل أي حقل اسم شخص (fullNameArabic أو firstName..lastName).
   - إذا كانت الصفحة عبارة عن سند وكالة أو مذكرة رسمية بدون أسماء مسافرين، لا تخترع اسم إنسان بل اترك حقول الاسم الشخصي فارغة واملأ الكائن المختص (agencyReceipt أو memoData أو permitDetails).
   - في الجداول المرقمة (مثل محضر الضبط 1 إلى 12): استخرج الصفوف الممتلئة فعلياً فقط وتجاهل الصفوف الفارغة تماماً (مثل 10-12 أو 3-12).
   - حوّل جميع الأرقام العربية الهندية المكتوبة بخط اليد أو المطبوعة (٠١٢٣٤٥٦٧٨٩) إلى أرقام إنجليزية (0123456789) في أرقام الجوازات والتواريخ وأرقام الهواتف.
4. إذا كانت الصورة جواز سفر:
   - ادمج الاسم واللقب في fullNameArabic، وضع اللقب في lastName، ووزّع باقي الأجزاء، واجمع الإنجليزي في fullNameEnglish.
   - إذا وُجدت أرقام هواتف مكتوبة بخط اليد على الهامش أو أسفل الجواز/البطاقة فاستخرجها في حقل phone.
   - إذا وُجد نص إقرار استلام مكتوب بخط اليد + توقيع/بصمة في أسفل صورة الجواز (مثل "أنا محمد طاهر... استلمت الجواز الأصل بصفتي الأخ")، فاملأ BOTH بيانات صاحب الجواز المطبوعة في الحقول الرئيسية AND بيانات المستلم والمقر في handoverDeclaration!
5. إذا كانت تأشيرة سفر (مثل KSA VISA): املأ visaDetails كاملاً (رقم التأشيرة visaNumber، رقم الطلب applicationNumber، المرجع/الهوية refNumber، اسم الكفيل/صاحب العمل sponsorName، تاريخ البداية validFrom، النهاية validUntil، مدة الإقامة stayDuration، المهنة occupation، جهة الإصدار placeOfIssue) بالإضافة لحقول المسافر (fullNameArabic, passportNumber, nationality).
6. إذا كانت سند مكتب سفر: املأ agencyReceipt كاملاً (اسم المكتب agencyName، رقم السند bondNumber، هواتف المكتب agencyPhone، هواتف العميل clientPhones، الوجهة destination).
7. إذا كانت مذكرة طلب تسليم جوازات أو خطاب رسمي أو تصريح تنقل: املأ memoData أو permitDetails كاملاً، واجعل suggestedDepartment = "correspondence" للمذكرات والطلبات والإقرارات، و "permits" للتصاريح، و "seizures" لمحاضر الضبط (بما فيها الجوازات الأجنبية المضبوطة)، و "travelers" للجوازات والتأشيرات اليمنية، و "foreigners" لجوازات وإقامات الأجانب.`;

    const response = await callGeminiWithRetry({
      model: 'gemini-4-hydrogen',
      contents: [
        { inlineData: { data: cleanBase64, mimeType: mimeType || 'image/jpeg' } },
        { text: prompt }
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            docType: { type: Type.STRING },
            isHandwritten: { type: Type.BOOLEAN },
            suggestedDepartment: { type: Type.STRING },
            rawTranscribedText: { type: Type.STRING },
            fullNameArabic: { type: Type.STRING },
            firstName: { type: Type.STRING },
            secondName: { type: Type.STRING },
            thirdName: { type: Type.STRING },
            fourthName: { type: Type.STRING },
            lastName: { type: Type.STRING },
            fullNameEnglish: { type: Type.STRING },
            idNumber: { type: Type.STRING },
            passportNumber: { type: Type.STRING },
            nationalId: { type: Type.STRING },
            phone: { type: Type.STRING },
            country: { type: Type.STRING },
            governorate: { type: Type.STRING },
            placeOfBirth: { type: Type.STRING },
            placeOfIssue: { type: Type.STRING },
            birthDate: { type: Type.STRING },
            issueDate: { type: Type.STRING },
            expiryDate: { type: Type.STRING },
            age: { type: Type.INTEGER },
            gender: { type: Type.STRING },
            profession: { type: Type.STRING },
            destination: { type: Type.STRING },
            agency: { type: Type.STRING },
            center: { type: Type.STRING },
            visitReason: { type: Type.STRING },
            visaType: { type: Type.STRING },
            requestNumber: { type: Type.STRING },
            status: { type: Type.STRING },
            mrzText: { type: Type.STRING },
            notes: { type: Type.STRING },
            records: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  serialNumber: { type: Type.STRING },
                  fullNameArabic: { type: Type.STRING },
                  fullNameEnglish: { type: Type.STRING },
                  idNumber: { type: Type.STRING },
                  phone: { type: Type.STRING },
                  country: { type: Type.STRING },
                  governorate: { type: Type.STRING },
                  birthDate: { type: Type.STRING },
                  profession: { type: Type.STRING },
                  destination: { type: Type.STRING },
                  agency: { type: Type.STRING },
                  center: { type: Type.STRING },
                  visaType: { type: Type.STRING },
                  receiveDate: { type: Type.STRING },
                  status: { type: Type.STRING },
                  notes: { type: Type.STRING },
                },
              },
            },
            seizureData: {
              type: Type.OBJECT,
              properties: {
                recordNumber: { type: Type.STRING },
                sendingUnit: { type: Type.STRING },
                seizurePort: { type: Type.STRING },
                seizureDate: { type: Type.STRING },
                driverName: { type: Type.STRING },
                driverPhone: { type: Type.STRING },
                carPlate: { type: Type.STRING },
                direction: { type: Type.STRING },
                reason: { type: Type.STRING },
                handoverStatusNote: { type: Type.STRING },
                passports: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      travelerName: { type: Type.STRING },
                      passportNumber: { type: Type.STRING },
                      nationality: { type: Type.STRING },
                      issueDate: { type: Type.STRING },
                      issueGovernorate: { type: Type.STRING },
                    },
                  },
                },
              },
            },
            visaDetails: {
              type: Type.OBJECT,
              properties: {
                visaNumber: { type: Type.STRING },
                applicationNumber: { type: Type.STRING },
                refNumber: { type: Type.STRING },
                sponsorName: { type: Type.STRING },
                validFrom: { type: Type.STRING },
                validUntil: { type: Type.STRING },
                stayDuration: { type: Type.STRING },
                occupation: { type: Type.STRING },
                placeOfIssue: { type: Type.STRING },
                entryType: { type: Type.STRING },
              },
            },
            agencyReceipt: {
              type: Type.OBJECT,
              properties: {
                agencyName: { type: Type.STRING },
                branch: { type: Type.STRING },
                licenseNumber: { type: Type.STRING },
                bondNumber: { type: Type.STRING },
                agencyPhone: { type: Type.STRING },
                clientPhones: { type: Type.STRING },
                destination: { type: Type.STRING },
                receiptDate: { type: Type.STRING },
                notes: { type: Type.STRING },
              },
            },
            memoData: {
              type: Type.OBJECT,
              properties: {
                memoNumber: { type: Type.STRING },
                memoDate: { type: Type.STRING },
                senderEntity: { type: Type.STRING },
                recipientEntity: { type: Type.STRING },
                subject: { type: Type.STRING },
                letterType: { type: Type.STRING },
                agencyPhone: { type: Type.STRING },
                representativeName: { type: Type.STRING },
                representativeRelation: { type: Type.STRING },
                representativeIdNumber: { type: Type.STRING },
                representativePhone: { type: Type.STRING },
                summaryText: { type: Type.STRING },
                requestedPassports: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      travelerName: { type: Type.STRING },
                      passportNumber: { type: Type.STRING },
                      nationality: { type: Type.STRING },
                      notes: { type: Type.STRING },
                    },
                  },
                },
              },
            },
            handoverDeclaration: {
              type: Type.OBJECT,
              properties: {
                isSignedHandover: { type: Type.BOOLEAN },
                ownerName: { type: Type.STRING },
                ownerPassportNumber: { type: Type.STRING },
                recipientName: { type: Type.STRING },
                relationToOwner: { type: Type.STRING },
                recipientPhone: { type: Type.STRING },
                recipientIdOrPassport: { type: Type.STRING },
                declarationText: { type: Type.STRING },
                hasFingerprint: { type: Type.BOOLEAN },
                handoverDate: { type: Type.STRING },
              },
            },
            permitDetails: {
              type: Type.OBJECT,
              properties: {
                permitCode: { type: Type.STRING },
                delegationName: { type: Type.STRING },
                organizationType: { type: Type.STRING },
                authorizedRoute: { type: Type.STRING },
                delegationHead: { type: Type.STRING },
                passportNumber: { type: Type.STRING },
                passengersCount: { type: Type.INTEGER },
                validFrom: { type: Type.STRING },
                validTo: { type: Type.STRING },
              },
            },
          },
        },
      }
    });

    const rawText = response.text || '{}';
    const parsed = JSON.parse(rawText);
    res.json({ success: true, parsed, rawText });
  } catch (error: any) {
    console.error('Gemini Document Image Analysis Error:', error);
    const msg = String(error?.message || '');
    const status = msg.includes('429') || error.status === 429 ? 429 : (msg.includes('503') || error.status === 503 ? 503 : 500);
    res.status(status).json({ success: false, error: msg || 'Failed to analyze document image' });
  }
});

// 2. Document Classifier Endpoint
app.post('/api/gemini/classify-document', async (req, res) => {
  try {
    const { textContent, fileName } = req.body;
    if (!textContent && !fileName) {
      return res.status(400).json({ error: 'No content or filename provided' });
    }

    const response = await getAiClient().models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `قم بتحليل نص أو اسم المستند الآتي (اسم الملف: ${fileName || 'غير معروف'}):
      ---
      ${textContent || ''}
      ---
      قم بتصنيف المستند بدقة وإرجاع النتيجة بصيغة JSON فقط:
      {
        "category": "traveler" | "visa" | "report" | "seizure" | "migrant" | "permit" | "correspondence",
        "confidence": 0.95,
        "suggestedModule": "اسم القسم المقترح في النظام (المسافرين، مذكرات الخارجية، المضبوطات والجوازات، الهجرة، تصاريح التنقل، المكاتبات والطلبات الرسمية)",
        "summary": "ملخص قصير لمحتوى الوثيقة",
        "extractedRecordsCount": 1,
        "extractedData": {
          "fullName": "",
          "idNumber": "",
          "nationality": "",
          "requestNumber": "",
          "notes": ""
        }
      }`,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    res.json({ success: true, classification: parsed });
  } catch (error: any) {
    console.error('Gemini Classification Error:', error);
    const status = error.message?.includes('429') || error.status === 429 ? 429 : 500;
    res.status(status).json({ success: false, error: error.message || 'Failed to classify document' });
  }
});

// 3. Smart Mapping Endpoint for Excel / PDF tables
app.post('/api/gemini/smart-mapping', async (req, res) => {
  try {
    const { columns, sampleRows } = req.body;
    if (!columns || !Array.isArray(columns)) {
      return res.status(400).json({ error: 'Columns array is required' });
    }

    const response = await getAiClient().models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `لديك أعمدة ملف مستورد (إكسل أو كشف PDF) لقسم جوازات ومنافذ حدودية:
      الأعمدة: ${JSON.stringify(columns)}
      عينات من البيانات: ${JSON.stringify(sampleRows || [])}
      
      قائمة حقول قاعدة البيانات المتاحة في النظام:
      - firstName (الاسم الأول)
      - lastName (اسم العائلة/اللقب)
      - fullName (الاسم الكامل)
      - idNumber (رقم الجواز أو الهوية)
      - nationality (الجنسية)
      - profession (المهنة)
      - birthDate (تاريخ الميلاد)
      - gender (الجنس)
      - issueDate (تاريخ الإصدار)
      - expiryDate (تاريخ الانتهاء)
      - organization (الجهة / المنظمة)
      - visaType (نوع التأشيرة)
      - workLocation (مكان العمل)
      - additionalInfo (معلومات إضافية)

      اقترح لكل عمود من أعمدة الملف ما يناسبه من حقول قاعدة البيانات. أرجع النتيجة بصيغة JSON فقط كالتالي:
      {
        "mappings": [
          { "sourceColumn": "اسم العمود الأصلي", "targetField": "اسم الحقل المقترح في قاعدة البيانات", "confidence": 0.98, "reason": "سبب المطابقة" }
        ]
      }`,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    res.json({ success: true, mappingResult: parsed });
  } catch (error: any) {
    console.error('Smart Mapping Error:', error);
    const status = error.message?.includes('429') || error.status === 429 ? 429 : 500;
    res.status(status).json({ 
      success: false, 
      error: error.message || 'Failed to generate smart mapping',
      details: error.details || []
    });
  }
});

// 4. Audio Transcription Endpoint (gemini-3.5-transcribe)
app.post('/api/gemini/transcribe-audio', async (req, res) => {
  try {
    const { audioBase64, mimeType, contextHint } = req.body;
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ success: false, error: 'No audio data provided' });
    }

    const cleanBase64 = audioBase64.replace(/^data:audio\/[a-zA-Z0-9.+-]+(?:;[^,]*)?,/, '');
    const normalizedMimeType = (typeof mimeType === 'string' && mimeType.split(';')[0].trim()) || 'audio/webm';

    const audioPart = {
      inlineData: {
        mimeType: normalizedMimeType,
        data: cleanBase64,
      },
    };

    const instruction = contextHint
      ? `قم بتفريغ هذا التسجيل الصوتي بدقة إلى نص عربي فصيح واضح ومباشر مناسب لسجلات الجوازات والمنافذ الأمنية (السياق: ${contextHint}). حافظ على دقة الأسماء وأرقام الجوازات واللوحات والتواريخ كما نُطقت. أعد النص المفرغ فقط دون أي مقدمات أو شروحات.`
      : 'قم بتفريغ هذا التسجيل الصوتي بدقة إلى نص عربي واضح ومباشر، مع الحفاظ على دقة الأسماء والأرقام كما نُطقت. أعد النص المفرغ فقط دون أي إضافات.';

    const response = await getAiClient().models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: { parts: [audioPart, { text: instruction }] },
    });

    const text = (response.text || '').trim();
    res.json({ success: true, text });
  } catch (error: any) {
    console.error('Gemini Audio Transcription Error:', error);
    const status = error.message?.includes('429') || error.status === 429 ? 429 : 500;
    res.status(status).json({
      success: false,
      error: error.message || 'Failed to transcribe audio',
    });
  }
});

// 5. Google Maps Grounding Endpoint (gemini-4-hydrogen + googleMaps tool)
app.post('/api/gemini/maps-grounding', async (req, res) => {
  try {
    const { query, latitude, longitude } = req.body;
    if (!query || typeof query !== 'string' || !query.trim()) {
      return res.status(400).json({ success: false, error: 'Query is required' });
    }

    const hasValidCoords =
      typeof latitude === 'number' &&
      typeof longitude === 'number' &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude);

    const config: any = {
      tools: [{ googleMaps: {} }],
    };

    if (hasValidCoords) {
      config.toolConfig = {
        retrievalConfig: {
          latLng: {
            latitude,
            longitude,
          },
        },
      };
    }

    const prompt = `أجب باللغة العربية بشكل منظم ومفيد لضباط المنافذ والجوازات وتصاريح التنقل في الجمهورية اليمنية عن الاستعلام الجغرافي التالي، مع توضيح المدن والمحافظات والمسافات والمعالم الرئيسية والنقاط المتاحة:
${query.trim()}`;

    const response = await getAiClient().models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config,
    });

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const mapSources = rawChunks
      .map((chunk: any) => {
        if (!chunk?.maps) return null;
        const reviewSnippets = Array.isArray(chunk.maps.placeAnswerSources?.reviewSnippets)
          ? chunk.maps.placeAnswerSources.reviewSnippets
              .map((s: any) => ({
                uri: s?.uri || '',
                title: s?.title || '',
                snippet: s?.snippet || '',
              }))
              .filter((s: any) => s.uri || s.snippet)
          : [];
        return {
          title: chunk.maps.title || 'موقع على خرائط Google',
          uri: chunk.maps.uri || '',
          placeId: chunk.maps.placeId || '',
          reviewSnippets,
        };
      })
      .filter((item: any) => item && (item.uri || item.title));

    res.json({
      success: true,
      text: (response.text || '').trim(),
      sources: mapSources,
    });
  } catch (error: any) {
    console.error('Gemini Maps Grounding Error:', error);
    const status = error.message?.includes('429') || error.status === 429 ? 429 : 500;
    res.status(status).json({
      success: false,
      error: error.message || 'Failed to query Google Maps grounding',
    });
  }
});

// 6. Evolving Sovereign Brain Conversational Endpoint (gemini-4-hydrogen)
app.post('/api/gemini/brain-chat', async (req, res) => {
  try {
    const {
      message,
      history,
      attachmentText,
      attachmentFileName,
      attachmentImageBase64,
      attachmentMimeType,
      brainContext,
    } = req.body || {};

    if (!message && !attachmentText && !attachmentImageBase64) {
      return res.status(400).json({ success: false, error: 'Message or attachment is required' });
    }

    const systemInstruction = `أنت "الدماغ السيادي المتطور" لنظام إدارة المنافذ والجوازات وشؤون الوافدين.
مهامك الأساسية:
1. التحدث مع الضابط بأسلوب واضح ومباشر بالعربية، والإجابة عن أسئلته حول الوثائق والسجلات.
2. قراءة البيانات والمستندات والصور المرفقة (جوازات، كشوفات إكسل، مذكرات، إقرارات تسليم، تصاريح، بلاغات)، وترجمتها عند وجود نصوص أجنبية (إنجليزي -> عربي والعكس).
3. استخراج البيانات الميدانية المنظمة واقتراح الوحدة المناسبة في النظام من القائمة الحصرية:
   - traveler (المسافرين المركزي / قوائم التتبع والحركة)
   - visa (مذكرات الخارجية وتأشيراتها والمنظمات ورحلات الإغاثة)
   - seizure (محاضر الضبط وجوازات المضبوطين / بدون تصريح / يسلح)
   - correspondence (المكاتبات وطلبات التسليم وإقرارات الاستلام الموقعة)
   - permit (تصاريح التنقل الداخلي)
   - foreigner (الوافدون الأجانب والإقامات)
   - refugee (شؤون اللاجئين وUNHCR)
   - migrant (المهاجرون غير النظاميون والترحيل)
   - report (بلاغات الضبط والتحري)
   - officer (ضباط المنافذ)
   - movement (حركة الأطقم والدوريات)
4. قاعدة صارمة (حظر التزييف): يُمنع منعاً باتاً اختلاق أي أسماء أو أرقام جوازات أو وضع عناوين أو مهن أو كلمات إدارية مكان أسماء الأشخاص. أي سجل مستخرج يجب أن يستند لنص واضح من المستخدم أو المرفق.
5. إذا طلب المستخدم تعليمك قاعدة جديدة أو تصحيح تصنيف أو معنى مصطلح، أو استنتجت قاعدة دائمة مفيدة من الوثيقة، اقترحها في learnedRuleProposal أو learnedFactProposal ليتم حفظها في قاعدة بيانات الدماغ الدائمة.

${typeof brainContext === 'string' && brainContext ? `السياق المخزن في قاعدة بيانات الدماغ حالياً:\n${brainContext}` : ''}`;

    const historyLines = Array.isArray(history)
      ? history
          .slice(-10)
          .map((h: any) => `${h.role === 'user' ? 'المستخدم' : 'الدماغ'}: ${String(h.text || '').slice(0, 600)}`)
          .join('\n')
      : '';

    const promptTextParts: string[] = [];
    if (historyLines) {
      promptTextParts.push(`سجل المحادثة السابق:\n${historyLines}`);
    }
    if (attachmentFileName || attachmentText) {
      promptTextParts.push(
        `مرفق ملف/بيانات (${String(attachmentFileName || 'مستند مرفق')}):\n${String(attachmentText || '').slice(0, 35000)}`
      );
    }
    promptTextParts.push(`رسالة المستخدم الحالية:\n${String(message || 'قم بتحليل المرفق وترجمته واستخراج بياناته واقتراح القسم المناسب.')}`);

    const parts: any[] = [];
    if (attachmentImageBase64 && typeof attachmentImageBase64 === 'string') {
      const cleanBase64 = attachmentImageBase64.replace(/^data:[^;]+;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: (typeof attachmentMimeType === 'string' && attachmentMimeType) || 'image/jpeg',
          data: cleanBase64,
        },
      });
    }
    parts.push({ text: promptTextParts.join('\n\n') });

    const response = await callGeminiWithRetry({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            replyAr: { type: Type.STRING },
            translatedText: { type: Type.STRING },
            suggestedCategory: { type: Type.STRING },
            suggestedModuleLabel: { type: Type.STRING },
            suggestedModuleReason: { type: Type.STRING },
            extractedRecords: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fullName: { type: Type.STRING },
                  idNumber: { type: Type.STRING },
                  nationality: { type: Type.STRING },
                  visaType: { type: Type.STRING },
                  agency: { type: Type.STRING },
                  organization: { type: Type.STRING },
                  status: { type: Type.STRING },
                  destination: { type: Type.STRING },
                  receiveDate: { type: Type.STRING },
                  additionalInfo: { type: Type.STRING },
                },
              },
            },
            learnedRuleProposal: {
              type: Type.OBJECT,
              properties: {
                instructionText: { type: Type.STRING },
                keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                targetCategory: { type: Type.STRING },
                ruleType: { type: Type.STRING },
              },
            },
            learnedFactProposal: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                content: { type: Type.STRING },
                sourceTerm: { type: Type.STRING },
                translatedTerm: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
          required: ['replyAr'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    res.json({ success: true, data: parsed });
  } catch (error: any) {
    console.error('Gemini Brain Chat Error:', error);
    const status = error.message?.includes('429') || error.status === 429 ? 429 : 500;
    res.status(status).json({
      success: false,
      error: error.message || 'Failed to converse with evolving brain',
    });
  }
});

function resolveListenPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const parsed = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT || 8080);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT || 3000);
  if (process.env.NODE_ENV !== 'production' && envPort === nginxPort) {
    return defaultAppPort;
  }
  return Number.isFinite(envPort) && envPort > 0 ? envPort : defaultAppPort;
}

async function startServer() {
  const PORT = resolveListenPort();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist', 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  server.on('error', (err) => {
    console.error(`Failed to bind server on 0.0.0.0:${PORT}:`, err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Fatal error during server startup:', err);
  process.exit(1);
});
