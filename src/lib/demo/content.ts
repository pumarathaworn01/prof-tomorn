import type { ExamDraft, Segment } from "../schemas";

/**
 * ชุดสาธิต: โจทย์ฝึกที่เขียนขึ้นใหม่ ไม่ใช่ข้อสอบจริง
 * ทุกข้อ is_demo = true และแหล่งที่มาเป็น "other" จึงไม่มีทางถูกนับในหน้าออกบ่อย
 */
const demoSource = (title: string) => ({
  file_name: `ชุดสาธิต Prof.Tomorn — ${title}`,
  source_type: "other" as const,
  year_be: null,
  round_no: null,
  page_from: null,
  page_to: null,
  quote: null,
  evidence_note: "โจทย์ฝึกสาธิต ไม่ใช่ข้อสอบจริง ไม่นับความถี่",
});

export const DEMO_KNEE: ExamDraft = {
  format: "OSCE",
  ward: "ortho",
  title: "Knee arthrocentesis (สาธิต)",
  title_en: "Knee arthrocentesis (demo)",
  station_kind: "procedure",
  default_minutes: 5,
  topic: { key: "knee-arthrocentesis", name_th: "การเจาะดูดน้ำในข้อเข่า", name_en: "Knee arthrocentesis", synonyms: ["เจาะข้อเข่า", "arthrocentesis", "knee tap"] },
  stem: "ชายอายุ 58 ปี เข่าขวาบวมร้อน 2 วัน แพทย์ต้องการเจาะดูดน้ำในข้อเข่าเพื่อส่งตรวจ จงทำหัตถการ knee arthrocentesis กับหุ่นจำลอง พร้อมพูดอธิบายแต่ละขั้นตอนให้ผู้คุมสอบฟัง",
  stem_en: "A 58-year-old man has a hot swollen right knee for 2 days. Perform knee arthrocentesis on the manikin and verbalise each step to the examiner.",
  pass_score: 42,
  pass_score_origin: "admin",
  parts: [],
  items: [
    { code: "K1", part_no: null, text: "แนะนำตัว และยืนยันชื่อ-สกุลผู้ป่วยด้วยกิริยาสุภาพ", text_en: "Introduces self and confirms patient identity politely", allowed_scores: [5, 2, 0], key_points: ["สวัสดี", "แนะนำตัว", "นักศึกษาแพทย์", "ชื่อ"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K2", part_no: null, text: "อธิบายข้อบ่งชี้และขั้นตอนของหัตถการ", text_en: "Explains indication and steps", allowed_scores: [5, 2, 0], key_points: ["เจาะ", "น้ำในข้อ", "ส่งตรวจ", "ข้อบ่งชี้"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K3", part_no: null, text: "ขอความยินยอมจากผู้ป่วย", text_en: "Obtains informed consent", allowed_scores: [5, 2, 0], key_points: ["ยินยอม", "consent"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K4", part_no: null, text: "จัดท่านอนหงาย เหยียดเข่าให้ตรงที่สุด", text_en: "Positions supine with knee extended", allowed_scores: [5, 2, 0], key_points: ["นอนหงาย", "เหยียดเข่า"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K5", part_no: null, text: "คลำ landmark และทำเครื่องหมายตำแหน่งที่จะเจาะ", text_en: "Palpates landmarks and marks the entry site", allowed_scores: [5, 2, 0], key_points: ["patella", "ทำเครื่องหมาย", "ตำแหน่ง"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K6", part_no: null, text: "ล้างมือและสวมถุงมือปราศจากเชื้อ", text_en: "Hand hygiene and sterile gloves", allowed_scores: [5, 2, 0], key_points: ["ล้างมือ", "ถุงมือ", "sterile"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K7", part_no: null, text: "ทำความสะอาดผิวหนัง (scrub & paint) และรอให้แห้ง", text_en: "Skin prep (scrub & paint) and lets it dry", allowed_scores: [5, 2, 0], key_points: ["ทำความสะอาด", "povidone", "chlorhexidine", "รอให้แห้ง"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K8", part_no: null, text: "ปูผ้าเจาะกลางปราศจากเชื้อ", text_en: "Applies sterile fenestrated drape", allowed_scores: [5, 2, 0], key_points: ["ผ้าเจาะกลาง", "ปูผ้า"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K9", part_no: null, text: "ฉีดยาชาเฉพาะที่บริเวณที่จะเจาะ", text_en: "Infiltrates local anaesthetic", allowed_scores: [5, 2, 0], key_points: ["ยาชา", "xylocaine", "lidocaine"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K10", part_no: null, text: "แทงเข็มเข้าข้อในตำแหน่งและทิศทางที่ถูกต้อง", text_en: "Inserts needle at the correct site and direction", allowed_scores: [5, 2, 0], key_points: ["แทงเข็ม", "patella", "ทิศทาง", "ขนาน"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K11", part_no: null, text: "ค่อยๆ ดูดน้ำในข้อและบอกลักษณะที่ได้", text_en: "Aspirates slowly and describes the fluid", allowed_scores: [5, 2, 0], key_points: ["ดูด", "น้ำในข้อ", "ลักษณะ", "สี"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "K12", part_no: null, text: "ถอนเข็ม ปิดแผล และแนะนำการปฏิบัติตัวหลังทำ", text_en: "Withdraws needle, dresses wound, gives aftercare advice", allowed_scores: [5, 2, 0], key_points: ["ปิดแผล", "ก๊อซ", "พลาสเตอร์", "อาการผิดปกติ", "ประคบเย็น"], origin: "admin", source_ref: "ชุดสาธิต" },
  ],
  order_rules: [
    { before_code: "K3", after_code: "K10", rule_text: "ขอความยินยอมก่อนแทงเข็ม" },
    { before_code: "K6", after_code: "K7", rule_text: "ล้างมือ/สวมถุงมือก่อนทำความสะอาดผิวหนัง" },
    { before_code: "K7", after_code: "K8", rule_text: "ทำความสะอาดผิวหนังก่อนปูผ้าเจาะกลาง" },
    { before_code: "K11", after_code: "K12", rule_text: "ดูดน้ำในข้อเสร็จก่อนปิดแผล" },
  ],
  sources: [demoSource("Knee arthrocentesis")],
};

export const DEMO_CHEST_PAIN: ExamDraft = {
  format: "OSCE",
  ward: "med",
  title: "Chest pain — ซักประวัติและตรวจร่างกาย (สาธิต)",
  title_en: "Chest pain — history & examination (demo)",
  station_kind: "mixed",
  default_minutes: 10,
  topic: { key: "acute-chest-pain", name_th: "เจ็บหน้าอกเฉียบพลัน", name_en: "Acute chest pain", synonyms: ["chest pain", "เจ็บหน้าอก", "pneumothorax"] },
  stem: "ชายอายุ 24 ปี เจ็บหน้าอกด้านขวาเฉียบพลัน 1 ชั่วโมง RR 24/min, HR 90/min, BP 120/80 mmHg, SpO2 93% RA จงซักประวัติ ตรวจร่างกายระบบหายใจพร้อมอธิบาย ส่งตรวจเบื้องต้น แจ้งการวินิจฉัย และให้คำแนะนำ (10 นาที)",
  stem_en: null,
  pass_score: null,
  pass_score_origin: null,
  parts: [],
  items: [
    { code: "CP1", part_no: null, text: "ซักข้อมูลทั่วไป ชื่อ โรคประจำตัว ยาที่ใช้", allowed_scores: [2, 1, 0], key_points: ["ชื่อ", "โรคประจำตัว", "ยา"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP2", part_no: null, text: "ซักลักษณะอาการเจ็บหน้าอก (onset, character, radiation, severity, aggravating/relieving)", allowed_scores: [2, 1, 0], key_points: ["เริ่ม", "เจ็บแบบไหน", "ร้าว", "คะแนน", "หายใจเข้า"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP3", part_no: null, text: "ซักอาการร่วม: เหนื่อย ไอ ไข้", allowed_scores: [2, 1, 0], key_points: ["เหนื่อย", "ไอ", "ไข้"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP4", part_no: null, text: "ซักประวัติเสี่ยง: สูบบุหรี่ อุบัติเหตุ โรคปอด/หัวใจ", allowed_scores: [2, 1, 0], key_points: ["สูบบุหรี่", "อุบัติเหตุ", "โรคปอด"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP5", part_no: null, text: "ตรวจร่างกายปอด ดู คลำ เคาะ ฟัง พร้อมอธิบาย", allowed_scores: [2, 1, 0], key_points: ["ดู", "คลำ", "trachea", "เคาะ", "ฟัง"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP6", part_no: null, text: "ส่ง CXR upright และแปลผล", allowed_scores: [2, 1, 0], key_points: ["CXR", "pleural line", "lung marking"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP7", part_no: null, text: "แจ้งการวินิจฉัย right spontaneous pneumothorax", allowed_scores: [2, 1, 0], key_points: ["pneumothorax", "ลมรั่ว"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
    { code: "CP8", part_no: null, text: "แนะนำการรักษา ให้ออกซิเจน นอนโรงพยาบาล", allowed_scores: [2, 1, 0], key_points: ["ออกซิเจน", "นอนโรงพยาบาล", "admit"], origin: "ai_draft", source_ref: "ร่างจาก AI (สาธิต)" },
  ],
  order_rules: [],
  sources: [demoSource("Chest pain")],
};

export const DEMO_MEQ_ASTHMA: ExamDraft = {
  format: "MEQ",
  ward: "med",
  title: "MEQ ไอเรื้อรังในหญิงอายุน้อย (สาธิต)",
  title_en: "MEQ: Chronic cough in a young woman (demo)",
  station_kind: null,
  default_minutes: 20,
  topic: { key: "asthma", name_th: "โรคหืด", name_en: "Asthma", synonyms: ["หอบหืด", "bronchial asthma"] },
  stem: "หญิงอายุ 22 ปี มาด้วยไอแห้งเป็นๆ หายๆ 6 สัปดาห์ ไอมากตอนกลางคืนและเช้ามืด บางครั้งแน่นหน้าอก ไม่มีไข้ ปฏิเสธโรคประจำตัว\nตรวจร่างกาย: V/S ปกติ, lungs clear ขณะมาตรวจ\nSetting: แพทย์เวชปฏิบัติทั่วไป โรงพยาบาลชุมชน",
  stem_en: "A 22-year-old woman has intermittent dry cough for 6 weeks, worse at night and early morning, with occasional chest tightness. No fever. No underlying disease. Vital signs normal; lungs clear. Setting: GP at a community hospital.",
  pass_score: null,
  pass_score_origin: null,
  parts: [
    { part_no: 1, reveal_text: null, question: "จงให้การวินิจฉัยแยกโรค 3 โรค และระบุประวัติเพิ่มเติมที่ช่วยวินิจฉัย", question_en: "Give 3 differential diagnoses and the additional history you would take." },
    { part_no: 2, reveal_text: "ประวัติเพิ่มเติม: อาการเป็นมากเมื่ออากาศเย็นและฝุ่น เคยได้ยินเสียงหวีดเวลาหายใจ มารดาเป็นโรคภูมิแพ้ ไม่สูบบุหรี่ ไม่ได้ใช้ยาประจำ", reveal_text_en: "More history: worse with cold air and dust, has heard wheezing, mother has allergies, non-smoker, no regular medication.", question: "จงส่งตรวจเพิ่มเติมที่ช่วยวินิจฉัย 2 อย่าง พร้อมเหตุผล", question_en: "Order 2 investigations to support the diagnosis, with reasons." },
    { part_no: 3, reveal_text: "Spirometry: FEV1/FVC 0.65, FEV1 68% predicted หลังพ่นยาขยายหลอดลม FEV1 เพิ่มขึ้น 18% (320 mL)\nCXR: ปกติ", reveal_text_en: "Spirometry: FEV1/FVC 0.65, FEV1 68% predicted; post-bronchodilator FEV1 +18% (320 mL). CXR normal.", question: "จงแปลผล spirometry และให้การวินิจฉัยพร้อมเหตุผล", question_en: "Interpret the spirometry and give your diagnosis with reasons." },
    { part_no: 4, reveal_text: "ผู้ป่วยมีอาการกลางวัน 3 ครั้ง/สัปดาห์ และตื่นกลางคืนเพราะไอ 1 ครั้ง/สัปดาห์", reveal_text_en: "Daytime symptoms 3 times/week; night waking once/week.", question: "จงวางแผนการรักษา (ระบุชื่อยา generic ไม่ต้องบอกขนาด) และให้คำแนะนำผู้ป่วย", question_en: "Plan treatment (generic names, no doses) and give patient advice." },
  ],
  items: [
    { code: "A1.1", part_no: 1, text: "วินิจฉัยแยกโรคได้ 3 โรคที่เหมาะสม (1 คะแนน/โรค)", allowed_scores: [3, 2, 1, 0], key_points: ["asthma", "GERD", "post-nasal drip", "allergic rhinitis", "pertussis", "ACE inhibitor"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "A1.2", part_no: 1, text: "ซักประวัติเพิ่มเติมที่ช่วยแยกโรค เช่น wheeze สิ่งกระตุ้น ภูมิแพ้ ประวัติครอบครัว กรดไหลย้อน ยา", allowed_scores: [2, 1, 0], key_points: ["wheeze", "หวีด", "กระตุ้น", "ภูมิแพ้", "ครอบครัว", "กรดไหลย้อน"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "A2.1", part_no: 2, text: "ส่ง spirometry with bronchodilator response หรือ PEFR variability พร้อมเหตุผล", allowed_scores: [2, 1, 0], key_points: ["spirometry", "bronchodilator", "peak flow", "PEFR"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "A3.1", part_no: 3, text: "แปลผล: obstructive pattern with significant bronchodilator response", allowed_scores: [2, 1, 0], key_points: ["obstructive", "อุดกั้น", "reversib", "bronchodilator response"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "A3.2", part_no: 3, text: "วินิจฉัย asthma พร้อมเหตุผลจากประวัติและผลตรวจ", allowed_scores: [2, 1, 0], key_points: ["asthma", "หืด"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "A4.1", part_no: 4, text: "เริ่มยาควบคุมอาการ ICS-formoterol หรือ ICS + reliever ที่เหมาะสม", allowed_scores: [3, 2, 1, 0], key_points: ["budesonide", "formoterol", "ICS", "corticosteroid"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "A4.2", part_no: 4, text: "ให้คำแนะนำ: เทคนิคพ่นยา หลีกเลี่ยงสิ่งกระตุ้น อาการกำเริบที่ต้องมาก่อนนัด บ้วนปากหลังพ่น", allowed_scores: [2, 1, 0], key_points: ["เทคนิคพ่นยา", "หลีกเลี่ยง", "กำเริบ", "บ้วนปาก", "นัด"], origin: "admin", source_ref: "ชุดสาธิต" },
  ],
  order_rules: [],
  sources: [demoSource("MEQ asthma")],
};

export const DEMO_MEQ_PPH: ExamDraft = {
  format: "MEQ",
  ward: "obgyn",
  title: "MEQ ตกเลือดหลังคลอด (สาธิต)",
  title_en: "MEQ: Postpartum haemorrhage (demo)",
  station_kind: null,
  default_minutes: 15,
  topic: { key: "postpartum-hemorrhage", name_th: "ตกเลือดหลังคลอด", name_en: "Postpartum hemorrhage", synonyms: ["PPH", "uterine atony"] },
  stem: "หญิง G2P1 อายุ 32 ปี GA 39 สัปดาห์ คลอดปกติทางช่องคลอด ทารกหนัก 3,900 กรัม หลังรกคลอด 15 นาที มีเลือดออกทางช่องคลอดต่อเนื่อง ประมาณ 700 mL",
  stem_en: null,
  pass_score: null,
  pass_score_origin: null,
  parts: [
    { part_no: 1, reveal_text: null, question: "จงประเมินและให้การดูแลเบื้องต้นทันที" },
    { part_no: 2, reveal_text: "BP 96/58 mmHg, HR 118/min มดลูกนุ่ม อยู่ระดับสะดือ รกคลอดครบ ไม่พบการฉีกขาดของช่องคลอด", question: "จงให้การวินิจฉัย และบอกสาเหตุที่เป็นไปได้ตามหลัก 4T" },
    { part_no: 3, reveal_text: "หลังให้ oxytocin และคลึงมดลูก ยังมีเลือดออกต่อเนื่อง", question: "จงบอกการรักษาขั้นถัดไป (ระบุชื่อยา generic ไม่ต้องบอกขนาด)" },
  ],
  items: [
    { code: "B1.1", part_no: 1, text: "การดูแลเบื้องต้น: เรียกคนช่วย เปิดเส้นให้สารน้ำ จองเลือด คลึงมดลูก ให้ uterotonic สวนปัสสาวะ", allowed_scores: [3, 2, 1, 0], key_points: ["เรียกคนช่วย", "IV", "สารน้ำ", "จองเลือด", "oxytocin", "คลึงมดลูก", "สวนปัสสาวะ"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "B2.1", part_no: 2, text: "วินิจฉัย postpartum hemorrhage จาก uterine atony", allowed_scores: [2, 1, 0], key_points: ["postpartum hemorrhage", "PPH", "ตกเลือดหลังคลอด", "atony"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "B2.2", part_no: 2, text: "บอกสาเหตุตามหลัก 4T: tone, trauma, tissue, thrombin", allowed_scores: [2, 1, 0], key_points: ["tone", "trauma", "tissue", "thrombin"], origin: "admin", source_ref: "ชุดสาธิต" },
    { code: "B3.1", part_no: 3, text: "การรักษาขั้นถัดไป: second-line uterotonic, tranexamic acid, balloon tamponade, เตรียมผ่าตัด/ส่งต่อ", allowed_scores: [3, 2, 1, 0], key_points: ["methylergonovine", "misoprostol", "carboprost", "tranexamic", "balloon", "ผ่าตัด"], origin: "admin", source_ref: "ชุดสาธิต" },
  ],
  order_rules: [],
  sources: [demoSource("MEQ PPH")],
};

/** transcript จำลองสำหรับโหมดไม่มี OpenAI key (ระบุบนหน้าผลว่าเป็นข้อมูลจำลอง) */
export const DEMO_TRANSCRIPTS: Record<string, Segment[]> = {
  "knee-arthrocentesis": [
    { segmentId: "s1", start: 0, end: 6, text: "สวัสดีครับ ผมนักศึกษาแพทย์ชื่อธนา ขอทราบชื่อและนามสกุลคุณลุงด้วยครับ" },
    { segmentId: "s2", start: 6, end: 16, text: "วันนี้หมอจะเจาะน้ำในข้อเข่าขวาเพื่อนำไปส่งตรวจ หาสาเหตุที่เข่าบวมครับ" },
    { segmentId: "s3", start: 16, end: 22, text: "ขั้นตอนคือใช้เข็มเล็กๆ ดูดออกจากข้อ อาจเจ็บเล็กน้อยนะครับ" },
    { segmentId: "s4", start: 22, end: 27, text: "คุณลุงยินยอมให้หมอทำหัตถการไหมครับ ขอบคุณครับ" },
    { segmentId: "s5", start: 27, end: 33, text: "ให้คุณลุงนอนหงาย เหยียดเข่าให้ตรงที่สุดครับ" },
    { segmentId: "s6", start: 33, end: 40, text: "คลำขอบ patella ด้านบนนอก แล้วทำเครื่องหมายตำแหน่งที่จะเจาะ", lowConfidence: true },
    { segmentId: "s7", start: 40, end: 47, text: "ล้างมือ แล้วสวมถุงมือ sterile ครับ" },
    { segmentId: "s8", start: 47, end: 52, text: "ปูผ้าเจาะกลางคลุมบริเวณเข่า" },
    { segmentId: "s9", start: 52, end: 60, text: "ทำความสะอาดผิวหนังด้วย povidone-iodine วนจากในออกนอก รอให้แห้ง" },
    { segmentId: "s10", start: 60, end: 70, text: "แทงเข็มใต้ขอบ patella ด้านบนนอก ทิศทางขนานกับพื้นเข้าไปในข้อ" },
    { segmentId: "s11", start: 70, end: 80, text: "ค่อยๆ ดูดน้ำในข้อออกมา ลักษณะสีเหลืองใส ไม่ขุ่น" },
    { segmentId: "s12", start: 80, end: 86, text: "ถอนเข็ม แล้วปิดแผลด้วยก๊อซครับ" },
  ],
  "acute-chest-pain": [
    { segmentId: "s1", start: 0, end: 8, text: "สวัสดีครับ ผมหมอธนา ขอทราบชื่อคุณด้วยครับ มีโรคประจำตัวหรือใช้ยาอะไรอยู่ไหมครับ" },
    { segmentId: "s2", start: 8, end: 20, text: "เจ็บหน้าอกเริ่มตอนไหน เจ็บแบบไหน ร้าวไปที่ใดไหม ให้คะแนนความเจ็บเท่าไหร่ หายใจเข้าแล้วเจ็บมากขึ้นไหม" },
    { segmentId: "s3", start: 20, end: 27, text: "มีเหนื่อย ไอ หรือไข้ร่วมด้วยไหมครับ" },
    { segmentId: "s4", start: 27, end: 33, text: "สูบบุหรี่ไหม เคยมีอุบัติเหตุที่หน้าอกไหมครับ" },
    { segmentId: "s5", start: 33, end: 50, text: "ขอตรวจปอดนะครับ ดูการขยายของทรวงอก คลำ trachea อยู่ตรงกลาง เคาะปอดขวาได้ hyperresonance ฟังเสียงหายใจขวาลดลง" },
    { segmentId: "s6", start: 50, end: 60, text: "ขอส่ง CXR upright ครับ เห็น visceral pleural line และไม่มี lung marking ด้านขวา" },
    { segmentId: "s7", start: 60, end: 68, text: "การวินิจฉัยคือ right spontaneous pneumothorax ครับ" },
    { segmentId: "s8", start: 68, end: 78, text: "คุณมีภาวะลมรั่วในช่องเยื่อหุ้มปอด ต้องให้ออกซิเจนและนอนโรงพยาบาลเพื่อติดตามอาการครับ" },
  ],
};

export const DEMO_DRAFTS = [DEMO_KNEE, DEMO_MEQ_ASTHMA, DEMO_MEQ_PPH];
