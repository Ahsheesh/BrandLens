
// Hindi strings for the modules namespace (Analysis and Gaps & evidence modules) — professional
// business register ("आप" form). See src/i18n/GLOSSARY.hi.md. Keep {placeholders} and **bold** exactly.
export const modules: Record<string, string> = {
  // ---- Analysis
  "analysis.deeper.summary": "रन की जानकारी, स्कोर, तुलनीयता, हर AI और प्रतिस्पर्धी",
  "analysis.deeper.facts": "यह विश्लेषण",

  // ---- Gaps & evidence: left pane
  "gaps.select": "चुनें",

  // ---- Gaps & evidence: right pane

  // ---- Truth Check (Gaps & evidence)
  "truth.title": "AI आपके बारे में क्या गलत बताता है",
  "truth.unavailable": "सच की जाँच लोड नहीं हो सकी। फिर कोशिश करने के लिए पेज रीलोड करें।",
  "truth.confirmFirst": "अपना पता, समय, कीमतें और सेवाएँ पक्की करें, फिर हम देखेंगे कि AI ग्राहकों को क्या बताता है।",
  "truth.confirmCta": "अपनी जानकारी पक्की करें",
  "truth.lead_one": "AI ने आपकी **{total} में से {n} जानकारी** कम से कम एक बार गलत बताई।",
  "truth.lead_other": "AI ने आपकी **{total} में से {n} जानकारियाँ** कम से कम एक बार गलत बताईं।",
  "truth.allRight": "जिस भी जवाब में आपकी कोई जानकारी बताई गई, वह सही थी।",
  "truth.nothingStated": "इस जाँच के किसी जवाब में आपकी जानकारी इतनी साफ़ नहीं बताई गई कि तुलना हो सके।",
  "truth.practice": "ये अभ्यास के जवाब हैं, किसी असली AI के नहीं। गलतियाँ बनावटी हैं।",
  "truth.notAskedYet": "इस जाँच में आपका नाम लेकर नहीं पूछा गया। अगली जाँच में पूछा जाएगा, इसलिए उसमें ज़्यादा मिलना चाहिए।",
  "truth.askingOff": "जाँच में आपका नाम लेकर नहीं पूछा जाता, इसलिए केवल वही जवाब देखे जाते हैं जिनमें आपका ज़िक्र आता है। इसे आप अपनी जानकारी के साथ चालू कर सकते हैं।",
  "truth.editFacts": "अपनी जानकारी बदलें",
  "truth.youSaid": "आपने पक्का किया: {value}",
  "truth.count": "यह बताने वाले **{stated} में से {wrong}** जवाबों में गलत।",
  "truth.range": "असल हिस्सा संभवतः {low} से {high} के बीच है।",
  "truth.countRight": "यह बताने वाले सभी {right} जवाबों में सही।",
  "truth.seeAnswers": "गलत जवाब देखें",
  "truth.fix": "इसे ठीक करने का तरीका देखें",
  "truth.state.wrong": "गलत",
  "truth.state.right": "सही",
  "truth.state.unclear": "खुद देख लें",
  "truth.state.silent": "ज़िक्र नहीं",
  "truth.fact.location": "जगह",
  "truth.fact.hours": "खुलने का समय",
  "truth.fact.closed_days": "बंद रहने के दिन",
  "truth.fact.price": "कीमत: {name}",
  "truth.fact.service": "सेवा: {name}",
  "truth.allDay": "24 घंटे खुला",
  "truth.everyDay": "हर दिन खुला",
  "truth.offered": "हम यह देते हैं",
  "truth.notOffered": "हम यह नहीं देते",
  "day.monday": "सोमवार",
  "day.tuesday": "मंगलवार",
  "day.wednesday": "बुधवार",
  "day.thursday": "गुरुवार",
  "day.friday": "शुक्रवार",
  "day.saturday": "शनिवार",
  "day.sunday": "रविवार",

  // ---- Rival discovery (Analysis)
  "rivals.title": "दूसरे नाम जो AI बार-बार लेता है",
  "rivals.intro": "अभी आपकी सूची में नहीं हैं। किसी को जोड़ें, आपकी उससे तुलना होगी।",
  "rivals.full": "आप पहले से अधिकतम प्रतिद्वंद्वी ट्रैक कर रहे हैं। नया जोड़ने के लिए एक हटाएँ।",
  "rivals.line": "**{name}** {total} में से {n} जवाबों में आता है।",
  "rivals.range": "{q} अलग-अलग सवालों में। कुल मिलाकर संभवतः {low} से {high} जवाबों में।",
  "rivals.track": "प्रतिस्पर्धी में जोड़ें",
  "rivals.trackAria": "प्रतिस्पर्धी में जोड़ें: {name}",
  "rivals.dismiss": "प्रतिद्वंद्वी नहीं",
  "rivals.dismissAria": "{name} प्रतिद्वंद्वी नहीं है",
  "rivals.tracked": "अब {name} ट्रैक हो रहा है। पिछली जाँचों की तुलना भी इसके साथ फिर से की गई है।",
  "rivals.dismissed": "{name} का सुझाव फिर नहीं आएगा।",
  "rivals.undone": "{name} के लिए बदलाव वापस लिया गया।",
  "rivals.error": "यह सेव नहीं हो सका। फिर कोशिश करें।",
  "rivals.isTracked": "आपने {name} जोड़ा।",
  "rivals.isDismissed": "{name}: प्रतिद्वंद्वी नहीं।",
  "rivals.undo": "वापस लें",
  "rivals.undoAria": "{name} के लिए वापस लें",
  "rivals.looking": "जवाबों में दूसरे नाम ढूँढे जा रहे हैं…",
};
