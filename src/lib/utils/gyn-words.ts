/** The words and names of OB/GYN operations: to suggest a case name (case-names.ts) and to tell one from a person's name (or-paste.ts). */
import { APP_NAMES } from './case-labels';

/** Ordinary OB/GYN procedure names. Written from general use, not copied from Epic's list. */
export const COMMON = `
HYSTERECTOMY, TOTAL, LAPAROSCOPIC
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGECTOMY
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, WITH BILATERAL SALPINGO-OOPHORECTOMY
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, ROBOT-ASSISTED, WITH BILATERAL SALPINGECTOMY
HYSTERECTOMY, TOTAL, LAPAROSCOPIC, ROBOT-ASSISTED, WITH BILATERAL SALPINGO-OOPHORECTOMY
HYSTERECTOMY, TOTAL, ABDOMINAL
HYSTERECTOMY, TOTAL, ABDOMINAL, WITH BILATERAL SALPINGO-OOPHORECTOMY
HYSTERECTOMY, VAGINAL
HYSTERECTOMY, VAGINAL, WITH BILATERAL SALPINGECTOMY
HYSTERECTOMY, VAGINAL, LAPAROSCOPIC-ASSISTED
HYSTERECTOMY, SUPRACERVICAL, LAPAROSCOPIC
HYSTERECTOMY, RADICAL
HYSTERECTOMY, RADICAL, WITH PELVIC LYMPHADENECTOMY
ROBOTIC TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY
ROBOTIC TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
ROBOTIC TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY, SENTINEL LYMPH NODE BIOPSY
TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY
TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
TOTAL ABDOMINAL HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
TOTAL VAGINAL HYSTERECTOMY
TOTAL VAGINAL HYSTERECTOMY, UTEROSACRAL LIGAMENT SUSPENSION
HYSTEROSCOPY, DIAGNOSTIC
HYSTEROSCOPY, OPERATIVE
HYSTEROSCOPY, WITH DILATION AND CURETTAGE
HYSTEROSCOPY, D&C
HYSTEROSCOPY, D&C, POLYPECTOMY
HYSTEROSCOPY, D&C, MYOMECTOMY
HYSTEROSCOPY, WITH POLYPECTOMY
HYSTEROSCOPY, WITH MYOMECTOMY
HYSTEROSCOPY, WITH ENDOMETRIAL ABLATION
HYSTEROSCOPY, WITH IUD REMOVAL
DILATION AND CURETTAGE OF UTERUS
DILATION AND CURETTAGE, SUCTION
DILATION AND EVACUATION OF UTERUS
LAPAROSCOPY, DIAGNOSTIC
LAPAROSCOPY, OPERATIVE
LAPAROSCOPY, WITH EXCISION OF ENDOMETRIOSIS
LAPAROSCOPY, WITH OVARIAN CYSTECTOMY
LAPAROSCOPY, WITH LYSIS OF ADHESIONS
LAPAROSCOPY, WITH TREATMENT OF ECTOPIC PREGNANCY
LAPAROTOMY, EXPLORATORY
LAPAROTOMY, EXPLORATORY, WITH TUMOR DEBULKING
LAPAROTOMY, STAGING
EXPLORATORY LAPAROTOMY, INTERVAL DEBULKING
EXPLORATORY LAPAROTOMY, TUMOR DEBULKING
SALPINGECTOMY, LAPAROSCOPIC, BILATERAL
SALPINGO-OOPHORECTOMY, LAPAROSCOPIC, BILATERAL
SALPINGO-OOPHORECTOMY, LAPAROSCOPIC, UNILATERAL
OOPHORECTOMY, LAPAROSCOPIC
CYSTECTOMY, OVARIAN, LAPAROSCOPIC
MYOMECTOMY, ABDOMINAL
MYOMECTOMY, LAPAROSCOPIC
MYOMECTOMY, HYSTEROSCOPIC
MYOMECTOMY, LAPAROSCOPIC, ROBOT-ASSISTED
TUBAL LIGATION, LAPAROSCOPIC
STERILIZATION, TUBAL, LAPAROSCOPIC
COLPORRHAPHY, ANTERIOR
COLPORRHAPHY, POSTERIOR
COLPORRHAPHY, ANTERIOR AND POSTERIOR
COLPOCLEISIS
COLPOPEXY, SACROSPINOUS LIGAMENT
SACROCOLPOPEXY, LAPAROSCOPIC
SACROCOLPOPEXY, LAPAROSCOPIC, ROBOT-ASSISTED
SACROCOLPOPEXY, ROBOTIC
SACROCOLPOPEXY, ROBOTIC ASSISTED
ROBOTIC SACROCOLPOPEXY
SLING, MIDURETHRAL
CYSTOSCOPY
CYSTOSCOPY, WITH URETERAL STENT PLACEMENT
VULVECTOMY, SIMPLE, PARTIAL
VULVECTOMY, RADICAL
VULVECTOMY, MODIFIED RADICAL
MODIFIED RADICAL VULVECTOMY
MODIFIED RADICAL HYSTERECTOMY
RADICAL HYSTERECTOMY, WITH PELVIC LYMPHADENECTOMY
VULVECTOMY, RADICAL, WITH INGUINOFEMORAL LYMPH NODE DISSECTION
EXCISION, LESION, VULVA
EXCISION, LESION, VAGINA
REPAIR, PERINEUM
BIOPSY, VULVA
BIOPSY, CERVIX
BIOPSY, ENDOMETRIUM
CONIZATION, CERVIX, COLD KNIFE
LEEP
LEEP, CERVIX
D&C
D&C, SUCTION
D&C, HYSTEROSCOPY
D&C, HYSTEROSCOPY, IUD INSERTION
D&C, HYSTEROSCOPY, MIRENA IUD INSERTION
LYSIS OF ADHESIONS
LYSIS OF ADHESIONS, LAPAROSCOPIC
D&E
ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY
ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGECTOMY
ROBOTIC ASSISTED TOTAL LAPAROSCOPIC HYSTERECTOMY, BILATERAL SALPINGO-OOPHORECTOMY
LOOP ELECTROSURGICAL EXCISION PROCEDURE OF CERVIX
TRACHELECTOMY
LYMPHADENECTOMY, PELVIC
LYMPH NODE BIOPSY, SENTINEL
OMENTECTOMY
PELVIC EXENTERATION
EXAM UNDER ANESTHESIA
EXAM UNDER ANESTHESIA, VAGINA
BRACHYTHERAPY, TANDEM AND OVOID PLACEMENT
INSERTION, INTRAUTERINE DEVICE
REMOVAL, INTRAUTERINE DEVICE
INCISION AND DRAINAGE, BARTHOLIN GLAND ABSCESS
MARSUPIALIZATION, BARTHOLIN GLAND CYST
CERCLAGE, CERVIX
CESAREAN SECTION
CESAREAN HYSTERECTOMY
REPAIR, FISTULA, VESICOVAGINAL
VAGINECTOMY
HYMENECTOMY
LABIAPLASTY
`.trim().split('\n');

/** More words of the field, to recognise a misread or cut one. */
const WORDS = `
mirena iud adhesion washing modified ablation abdominal abscess adhesions adnexal anesthesia anterior aortic appendectomy approach aspiration assisted bilateral biopsies bladder bowel brachytherapy
capsule catheter cavity cervical chemotherapy chromotubation chromopertubation closure colectomy colpectomy colposcopy complete conversion culdoplasty curettage cystectomy
cystotomy debridement debulking diagnostic diaphragm dilation dissection drainage electrosurgical endocervical endometrial endometrioma endometriosis enterocele evacuation evaluation examination
excision excisional exploration exploratory extensive fallopian femoral fibroid fistula fixation frozen fulguration gland groin guidance guided hematoma hernia hyperthermic hysteroscopic incision infracolic
inguinal inguinofemoral insertion interval intraperitoneal intrauterine laparoscopic laparoscopically laparotomy laser lesion ligament ligation lymphadenectomy lymphatic mapping mass mesh midurethral minilaparotomy
morcellation myomectomy node nodes occlusion omental omentectomy oophoropexy open operative ovarian paraaortic partial pelvic perineal perineoplasty perineorrhaphy peritoneal peritoneum placement polypectomy port possible
posterior pregnancy primary procedure prolapse radical removal repair resection retained retropubic revision robotic sacrohysteropexy sacrospinous salpingectomy salpingostomy salpingotomy section sentinel septum simple
skinning sling specimen staging sterilization supracervical surgical suspension synechiae total transection trachelectomy transobturator transvaginal treatment tubal tumor ultrasound unilateral ureteral ureterolysis urethral
urethropexy reduction injection colpotomy bulking botox botulinum augmentation myolysis ectopic tubo clitoral clitoris hood inner minora majora hysterotomy agent urethra filshie clip clips lesions abdomen vaporization cervix tube tubes tubal postpartum vulva perineum intraoperative
destruction ovary ovaries ovoid ovoids tandem hysteropexy gland glands cyst cysts polyp polyps fibroids myoma cesarean delivery cerclage bartholin skin graft flap urethrolysis colostomy ileostomy colotomy enterotomy neurectomy dilatation cystostomy nephrostomy gastrostomy vaginotomy trachelorrhaphy vulvoscopy vaginoscopy proctoscopy sigmoidoscopy metroplasty salpingoplasty fimbrioplasty tuboplasty neovagina uterine uterosacral uterus vagina vaginal vesicovaginal vulvar washings wound
`.trim().split(/\s+/);

/** Every word above, in small letters, with the case conference app's longer ones (a short one can be a surname). */
export const VOCABULARY = new Set([...WORDS, ...APP_NAMES.flatMap((n) => n.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 7), ...COMMON.flatMap((n) => n.toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean))]);
