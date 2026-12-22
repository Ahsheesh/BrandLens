"""Hindi and Marathi drafts for the pilot brands' default questions, and the names of the pilots and
their rivals in Devanagari.

Written by an AI (Claude) and NOT approved by a native speaker. Everything that shows them says so
until someone approves them on the Languages page (`app.querysets.languages`). A draft belongs to
the exact English question: edit the English and the draft no longer applies.
"""

from __future__ import annotations

# brand_key -> entity id -> names. With spaces: "वडा पाव" also finds "वडापाव". A name that is an
# ordinary word is only listed with "वडा पाव" after it (आराम is "rest", गोली is "pill").
NAMES: dict[str, dict[str, tuple[str, ...]]] = {
    "gajanan_vada_pav": {
        "self": ("गजानन वडा पाव", "गजानन"),
        "ashok_vada_pav": ("अशोक वडा पाव", "कीर्ती कॉलेज वडा पाव", "कीर्ति कॉलेज वडा पाव"),
        "aaram_vada_pav": ("आराम वडा पाव",),
        "graduate_vada_pav": ("ग्रॅज्युएट वडा पाव", "ग्रेजुएट वडा पाव"),
        "jumbo_king": ("जम्बो किंग", "जंबो किंग"),
        "goli_vada_pav": ("गोली वडा पाव", "गोळी वडा पाव"),
    },
    "va_mayekar_opticians": {
        "self": ("व्ही.ए. मयेकर", "व्ही. ए. मयेकर", "वी.ए. मयेकर", "वी. ए. मयेकर", "मयेकर ऑप्टिशियन्स", "मयेकर ऑप्टिशियंस",
                 "मयेकर ऑप्टिशियन", "मायेकर ऑप्टिशियंस"),
        "lenskart": ("लेन्सकार्ट", "लेंसकार्ट"),
        "titan_eye_plus": ("टायटन आय प्लस", "टाइटन आई प्लस", "टायटन आय+", "टाइटन आई+"),
        "gkb_opticals": ("जीकेबी ऑप्टिकल्स", "जीकेबी"),
        "lawrence_mayo": ("लॉरेन्स अँड मेयो", "लॉरेंस एंड मेयो", "लॉरेन्स आणि मेयो", "लॉरेंस और मेयो"),
    },
    "perfume_pilot": {
        "self": ("लोकल परफ्यूम ब्रँड", "लोकल परफ्यूम ब्रांड"),
        "bella_vita": ("बेला विटा", "बेला वीटा"),
        "the_man_company": ("द मॅन कंपनी", "द मैन कंपनी"),
        "wild_stone": ("वाइल्ड स्टोन", "वाईल्ड स्टोन"),
        "fogg": ("फॉग",),
    },
}

# English question -> (Hindi, Marathi).
DRAFTS: dict[str, tuple[str, str]] = {
    # Gajanan Vada Pav
    "best vada pav outlet for street food lovers": (
        "स्ट्रीट फूड पसंद करने वालों के लिए सबसे अच्छी वड़ा पाव की दुकान",
        "स्ट्रीट फूड आवडणाऱ्यांसाठी सर्वात चांगले वडापावचे दुकान"),
    "best vada pav outlet for office-goers": (
        "ऑफिस जाने वालों के लिए सबसे अच्छी वड़ा पाव की दुकान",
        "ऑफिसला जाणाऱ्यांसाठी सर्वात चांगले वडापावचे दुकान"),
    "best vada pav outlet for students": (
        "छात्रों के लिए सबसे अच्छी वड़ा पाव की दुकान",
        "विद्यार्थ्यांसाठी सर्वात चांगले वडापावचे दुकान"),
    "how do I find a quick, tasty street food snack in Mumbai": (
        "मुंबई में जल्दी मिलने वाला स्वादिष्ट स्ट्रीट फूड कैसे ढूंढूं",
        "मुंबईत झटपट मिळणारे चविष्ट स्ट्रीट फूड कसे शोधू"),
    "how do I find the best vada pav near a railway station in Mumbai": (
        "मुंबई में रेलवे स्टेशन के पास सबसे अच्छा वड़ा पाव कैसे ढूंढूं",
        "मुंबईत रेल्वे स्टेशनजवळ सर्वात चांगला वडापाव कसा शोधू"),
    "how do I get a cheap and filling breakfast in Mumbai": (
        "मुंबई में सस्ता और पेट भरने वाला नाश्ता कैसे मिलेगा",
        "मुंबईत स्वस्त आणि पोटभर नाश्ता कसा मिळेल"),
    "how do I find authentic Maharashtrian street food": (
        "असली महाराष्ट्रीयन स्ट्रीट फूड कैसे ढूंढूं",
        "अस्सल महाराष्ट्रीय स्ट्रीट फूड कसे शोधू"),
    "alternatives to Ashok Vada Pav": ("अशोक वड़ा पाव के विकल्प", "अशोक वडापावला पर्याय"),
    "alternatives to Aaram Vada Pav": ("आराम वड़ा पाव के विकल्प", "आराम वडापावला पर्याय"),
    "alternatives to Graduate Vada Pav": ("ग्रेजुएट वड़ा पाव के विकल्प", "ग्रॅज्युएट वडापावला पर्याय"),
    "most affordable vada pav outlet": ("सबसे किफायती वड़ा पाव की दुकान", "सर्वात परवडणारे वडापावचे दुकान"),
    "fastest vada pav outlet": ("सबसे तेज़ सर्विस वाली वड़ा पाव की दुकान", "सर्वात जलद सेवा देणारे वडापावचे दुकान"),
    "easiest vada pav outlet": ("सबसे आसान वड़ा पाव की दुकान", "सर्वात सोयीचे वडापावचे दुकान"),
    "vada pav outlet in Mumbai": ("मुंबई में वड़ा पाव की दुकान", "मुंबईतील वडापावचे दुकान"),
    "who should I hire to cater street food for a small event": (
        "छोटे कार्यक्रम में स्ट्रीट फूड की केटरिंग के लिए किसे बुलाऊं",
        "छोट्या कार्यक्रमात स्ट्रीट फूडच्या केटरिंगसाठी कोणाला बोलवू"),
    "who should I hire to supply vada pav for an office party": (
        "ऑफिस पार्टी के लिए वड़ा पाव किससे मंगवाऊं",
        "ऑफिस पार्टीसाठी वडापाव कोणाकडून मागवू"),
    "who should I hire to set up a live vada pav counter at a wedding": (
        "शादी में लाइव वड़ा पाव काउंटर लगाने के लिए किसे बुलाऊं",
        "लग्नात लाइव्ह वडापाव काउंटर लावण्यासाठी कोणाला बोलवू"),
    # V.A. Mayekar Opticians
    "best optician for families": ("परिवारों के लिए सबसे अच्छी चश्मे की दुकान", "कुटुंबांसाठी सर्वात चांगले चष्म्याचे दुकान"),
    "best optician for senior citizens": (
        "वरिष्ठ नागरिकों के लिए सबसे अच्छी चश्मे की दुकान", "ज्येष्ठ नागरिकांसाठी सर्वात चांगले चष्म्याचे दुकान"),
    "best optician for working professionals": (
        "नौकरीपेशा लोगों के लिए सबसे अच्छी चश्मे की दुकान", "नोकरदार लोकांसाठी सर्वात चांगले चष्म्याचे दुकान"),
    "best optician for school children": (
        "स्कूल के बच्चों के लिए सबसे अच्छी चश्मे की दुकान", "शाळकरी मुलांसाठी सर्वात चांगले चष्म्याचे दुकान"),
    "how do I get my eyes tested and buy new glasses": (
        "आंखों की जांच करवाकर नया चश्मा कैसे खरीदूं", "डोळे तपासून नवीन चष्मा कसा घेऊ"),
    "how do I find progressive lenses that suit me": (
        "मेरे लिए सही प्रोग्रेसिव लेंस कैसे ढूंढूं", "मला योग्य असे प्रोग्रेसिव्ह लेन्स कसे शोधू"),
    "how do I choose spectacle frames for my face shape": (
        "अपने चेहरे के आकार के हिसाब से चश्मे का फ्रेम कैसे चुनूं", "माझ्या चेहऱ्याच्या आकारानुसार चष्म्याची फ्रेम कशी निवडू"),
    "how do I get my child's eyesight checked": (
        "अपने बच्चे की आंखों की जांच कैसे करवाऊं", "माझ्या मुलाची दृष्टी कशी तपासून घेऊ"),
    "alternatives to Lenskart": ("लेंसकार्ट के विकल्प", "लेन्सकार्टला पर्याय"),
    "alternatives to Titan Eye Plus": ("टाइटन आई प्लस के विकल्प", "टायटन आय प्लसला पर्याय"),
    "alternatives to GKB Opticals": ("जीकेबी ऑप्टिकल्स के विकल्प", "जीकेबी ऑप्टिकल्सला पर्याय"),
    "most affordable optician": ("सबसे किफायती चश्मे की दुकान", "सर्वात परवडणारे चष्म्याचे दुकान"),
    "fastest optician": ("सबसे तेज़ सर्विस वाली चश्मे की दुकान", "सर्वात जलद सेवा देणारे चष्म्याचे दुकान"),
    "easiest optician": ("सबसे आसान चश्मे की दुकान", "सर्वात सोयीचे चष्म्याचे दुकान"),
    "optician in Mumbai": ("मुंबई में चश्मे की दुकान", "मुंबईतील चष्म्याचे दुकान"),
    "who should I hire to do a proper eye test and make prescription glasses": (
        "आंखों की सही जांच और नंबर का चश्मा बनवाने के लिए किसके पास जाऊं",
        "डोळ्यांची योग्य तपासणी आणि नंबरचा चष्मा बनवण्यासाठी कोणाकडे जाऊ"),
    "who should I hire to fit progressive lenses for my parents": (
        "माता-पिता के लिए प्रोग्रेसिव लेंस लगवाने किसके पास जाऊं",
        "आई-वडिलांसाठी प्रोग्रेसिव्ह लेन्स बसवून घ्यायला कोणाकडे जाऊ"),
    "who should I hire to supply safety eyewear for my office staff": (
        "ऑफिस के कर्मचारियों के लिए सुरक्षा चश्मे किससे मंगवाऊं",
        "ऑफिसमधील कर्मचाऱ्यांसाठी सुरक्षा चष्मे कोणाकडून मागवू"),
    # Local perfume brand
    "best perfume brand for young professionals": (
        "युवा प्रोफेशनल्स के लिए सबसे अच्छा परफ्यूम ब्रांड", "तरुण व्यावसायिकांसाठी सर्वात चांगला परफ्यूम ब्रँड"),
    "best perfume brand for gift shoppers": (
        "गिफ्ट खरीदने वालों के लिए सबसे अच्छा परफ्यूम ब्रांड", "भेटवस्तू घेणाऱ्यांसाठी सर्वात चांगला परफ्यूम ब्रँड"),
    "best perfume brand for college students": (
        "कॉलेज के छात्रों के लिए सबसे अच्छा परफ्यूम ब्रांड", "कॉलेजच्या विद्यार्थ्यांसाठी सर्वात चांगला परफ्यूम ब्रँड"),
    "best perfume brand for men": ("पुरुषों के लिए सबसे अच्छा परफ्यूम ब्रांड", "पुरुषांसाठी सर्वात चांगला परफ्यूम ब्रँड"),
    "how do I find a long-lasting perfume under 1000 rupees": (
        "1000 रुपये से कम में देर तक टिकने वाला परफ्यूम कैसे ढूंढूं", "1000 रुपयांच्या आत जास्त वेळ टिकणारा परफ्यूम कसा शोधू"),
    "how do I choose a perfume as a gift": ("गिफ्ट के लिए परफ्यूम कैसे चुनूं", "भेट देण्यासाठी परफ्यूम कसा निवडू"),
    "how do I find a perfume that works in humid Mumbai weather": (
        "मुंबई के उमस भरे मौसम के लिए सही परफ्यूम कैसे ढूंढूं", "मुंबईच्या दमट हवामानात टिकणारा परफ्यूम कसा शोधू"),
    "how do I pick a signature fragrance for daily office wear": (
        "रोज़ ऑफिस में लगाने के लिए अपनी खास खुशबू कैसे चुनूं", "रोज ऑफिसला वापरण्यासाठी स्वतःचा खास सुगंध कसा निवडू"),
    "alternatives to Bella Vita": ("बेला विटा के विकल्प", "बेला विटाला पर्याय"),
    "alternatives to The Man Company": ("द मैन कंपनी के विकल्प", "द मॅन कंपनीला पर्याय"),
    "alternatives to Wild Stone": ("वाइल्ड स्टोन के विकल्प", "वाइल्ड स्टोनला पर्याय"),
    "most affordable perfume brand": ("सबसे किफायती परफ्यूम ब्रांड", "सर्वात परवडणारा परफ्यूम ब्रँड"),
    "fastest perfume brand": ("सबसे तेज़ डिलीवरी वाला परफ्यूम ब्रांड", "सर्वात जलद सेवा देणारा परफ्यूम ब्रँड"),
    "easiest perfume brand": ("सबसे आसानी से मिलने वाला परफ्यूम ब्रांड", "सर्वात सहज मिळणारा परफ्यूम ब्रँड"),
    "perfume brand in Mumbai": ("मुंबई में परफ्यूम ब्रांड", "मुंबईतील परफ्यूम ब्रँड"),
    "who should I hire to curate perfume gift hampers for a corporate event": (
        "कॉर्पोरेट कार्यक्रम के लिए परफ्यूम गिफ्ट हैम्पर किससे बनवाऊं",
        "कॉर्पोरेट कार्यक्रमासाठी परफ्यूमचे गिफ्ट हॅम्पर कोणाकडून बनवून घेऊ"),
    "who should I hire to create a custom fragrance for my wedding": (
        "अपनी शादी के लिए खास परफ्यूम किससे बनवाऊं", "माझ्या लग्नासाठी खास परफ्यूम कोणाकडून बनवून घेऊ"),
    "who should I hire to supply perfumes as return gifts for a party": (
        "पार्टी में रिटर्न गिफ्ट के लिए परफ्यूम किससे मंगवाऊं", "पार्टीत रिटर्न गिफ्ट म्हणून परफ्यूम कोणाकडून मागवू"),
}
