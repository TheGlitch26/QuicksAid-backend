// Every user-facing text the server sends, in one place.
// The frontend translates a text only when the exact same Azerbaijani string is a key in
// frontend/src/core/i18n/en.js and ru.js. Texts marked NEW are not in that dictionary yet:
// they show in Azerbaijani in every language until the frontend adds them (list in PLAN.md).

export const T = {
  // Generic
  requestFailed: 'Sorğu yerinə yetirilmədi.',
  sessionExpired: 'Sessiya bitib. Yenidən daxil olun.',
  serverError: 'Server cavab vermədi. Bir az sonra yenidən cəhd edin.',
  notFound: 'Tapılmadı.', // NEW
  forbidden: 'Bu əməliyyat üçün icazəniz yoxdur.', // NEW
  adminOnly: 'Bu əməliyyat yalnız admin üçündür.',
  managerOnly: 'Bu bölmə yalnız müdir üçündür.',
  mustChangePassword: 'İlk girişdə şifrə dəyişmək məcburidir',
  tooManyAttempts: 'Çox sayda cəhd edildi. Bir neçə dəqiqədən sonra yenidən yoxlayın.', // NEW

  // Login
  wrongStaffCredentials: 'Xidməti ID və ya şifrə yanlışdır.',
  wrongCitizenCredentials: 'Telefon nömrəsi və ya şifrə yanlışdır.', // NEW
  accountBlocked: 'Hesabınız bloklanıb. Admininizə müraciət edin.',
  wrongCrewCredentials: 'Ekipaj kodu və ya şifrə yanlışdır.',
  crewOutOfService: 'Bu ekipaj hazırda xətdə deyil (təmirdə). Dispetçerə müraciət edin.',
  deskRequired: 'Masanı seçin: Tətbiq, Zəng və ya Müdir.',
  deskManagerAccount: 'Bu hesab müdir hesabıdır. «Müdir» seçib daxil olun.',
  deskNotManager: 'Bu hesab müdir hesabı deyil. Öz masanızı seçin.',
  deskPhone: 'Bu hesab zəng masasına təyin olunub. «Zəng» seçin.',
  deskApp: 'Bu hesab tətbiq masasına təyin olunub. «Tətbiq» seçin.',
  wrongCode: 'Kod yanlışdır.',
  codeExpired: 'Kodun vaxtı bitib. Yeni kod istəyin.', // NEW
  sessionNotFound: 'Sessiya tapılmadı.',

  // Sign-up and passwords
  invalidPhone: 'Nömrəni +994 50 123 45 67 formatında yazın.',
  invalidFin: 'FİN yanlışdır.',
  invalidSerial: 'Seriya nömrəsi yanlışdır.',
  personNotFound: 'Bu FİN ilə şəxs reyestrdə tapılmadı.', // NEW
  identityNotFound: 'Şəxsiyyət təsdiqi tapılmadı. Yenidən başlayın.',
  phoneNotVerified: 'Telefon nömrəsi təsdiqlənməyib. Kodu yenidən istəyin.', // NEW
  phoneTaken: 'Bu nömrə ilə hesab artıq var. Daxil olun və ya şifrəni bərpa edin.', // NEW
  finTaken: 'Bu şəxsiyyət vəsiqəsi ilə hesab artıq var. Daxil olun və ya şifrəni bərpa edin.', // NEW
  passwordTooShort: 'Şifrə ən azı 8 simvoldan ibarət olmalıdır.', // NEW
  wrongCurrentPassword: 'Hazırkı şifrə yanlışdır.',
  samePassword: 'Yeni şifrə köhnəsindən fərqli olmalıdır.',
  simaUnavailable: 'SİMA ilə giriş hələ qoşulmayıb. Telefon nömrəsi və şifrə ilə daxil olun.', // NEW

  // Admin: staff
  staffNotFound: 'İşçi tapılmadı.',
  managerNotFound: 'Müdir tapılmadı.', // NEW
  cannotBlockSelf: 'Öz hesabınızı bloklaya bilməzsiniz.',
  nameRequired: 'Ad və soyadı yazın.',

  // Admin: hospitals and crews
  hospitalNotFound: 'Xəstəxana tapılmadı.',
  ambulanceNotFound: 'Ekipaj tapılmadı.',
  ambulanceExists: 'Bu kodla ekipaj artıq var.',
  unitCodeIsLogin: 'Bu kod işçi hesabının xidməti ID-sidir. Başqa kod seçin.', // NEW
  invalidAmbulanceCode: 'Ekipaj kodunu düzgün yazın, məsələn: TTY-30.', // NEW
  invalidService: 'Bu briqada tipində belə xidmət yoxdur.', // NEW
  unitDetailsRequired: 'Briqadanın tipini və tərkibini yazın.', // NEW

  // Call types (manager)
  reasonNotFound: 'Çağırış növü tapılmadı.',
  reasonNameRequired: 'Növün adını yazın.',
  reasonNameTooLong: 'Ad 60 simvoldan uzun olmamalıdır.',
  reasonExists: 'Bu adda növ artıq var.',
  builtInName: 'Sabit növün adı dəyişdirilmir.',
  otherAlwaysActive: '«Digər» növü həmişə aktiv qalır.',
  otherAlwaysCitizen: '«Digər» vətəndaş tətbiqində həmişə qalır.',

  // Profile
  phoneLocked: 'Telefon nömrəsi hesabın girişidir və burada dəyişdirilmir.', // NEW
  invalidBlood: 'Qan qrupunu siyahıdan seçin.', // NEW
  invalidBirthDate: 'Doğum tarixi düzgün deyil.',
  invalidPhoto: 'Şəkil JPEG, PNG və ya WebP formatında, 1 MB-dan kiçik olmalıdır.', // NEW
  recordsHospitalOnly: 'Tibbi qeydləri yalnız xəstəxana əlavə edir.', // NEW

  // Family
  phoneRequired: 'Telefon nömrəsini yazın.',
  familyMemberNotFound: 'Ailə üzvü tapılmadı.', // NEW
  familyLimit: 'Ən çox 10 ailə üzvü əlavə etmək olar.', // NEW
  inviteCodeFormat: 'Kod belə olmalıdır: TTY-1234.',
  ownInviteCode: 'Bu, sizin öz dəvət kodunuzdur. Onu ailə üzvünüzə göndərin.',
  alreadyRequested: 'Bu koda artıq müraciət göndərmisiniz.',
  inviteNotFound: 'Bu kodla dəvət tapılmadı. Kodu yenidən yoxlayın.',
  noRequestYet: 'Bu kodla hələ heç kim müraciət göndərməyib.', // NEW

  // Medications
  medicationNotFound: 'Dərman tapılmadı.',
  medNameRequired: 'Dərmanın adını yazın.',
  doseRequired: 'Dozanı yazın.',
  daysRequired: 'Ən azı bir gün seçin.',
  duplicateTimes: 'Eyni saat iki dəfə seçilib. Saatları fərqli edin.',
  endBeforeStart: 'Bitmə tarixi başlamadan əvvəl ola bilməz.',

  // Calls
  callNotFound: 'Çağırış tapılmadı.',
  callTaken: 'Bu çağırışı artıq başqa dispetçer qəbul edib.',
  acceptDispatcherOnly: 'Çağırışı yalnız dispetçer qəbul edir.',
  otherDispatchersCall: 'Bu çağırış başqa dispetçerə aiddir.',
  phoneSheetOnly: 'Zəng vərəqəsini yalnız zəng dispetçeri yaradır.',
  reasonRequired: 'Çağırışın səbəbini seçin.',
  callerPhoneRequired: 'Çağıran şəxsin nömrəsini yazın.',
  addressRequired: 'Ünvanı yazın: rayon və küçə.',
  finLength: 'FİN 7 simvol olmalıdır.',
  registryNotFound: 'Bu FİN ilə şəxs tapılmadı (demo). Məlumatı əl ilə yazın.',
  transferNotFound: 'Çağırış və ya dispetçer tapılmadı.',
  cannotCancel: 'Bu mərhələdə çağırışı ləğv etmək olmur.',
  stepNotAllowed: 'Bu addıma indi keçmək olmur.',
  crewRequired: 'Əvvəl ekipaj təyin edin.',
  hospitalRequired: 'Xəstəxananı seçin.',
  badOutcome: 'Nəticə yanlışdır.',
  doctorRefusalOnScene: 'Həkimə imtina yalnız ekipaj yerində olanda qeyd olunur.',
  refusalCrewOnScene: 'Ekipaj yerindədir: «Həkimə imtina» seçin.',
  refusalByRequired: 'Çağırışı ləğv edən şəxsi yazın.',
  manualReasonRequired: 'Əl ilə bağlamanın səbəbini yazın.',
  levelReasonRequired: 'Dərəcəni dəyişmək üçün səbəb yazın.',
  outsideServiceArea: 'Ünvan xidmət ərazisindən kənardadır.',
  emptyMessage: 'Mesaj boşdur.',
  emptyNote: 'Qeyd boşdur.',
  noPermission: 'İcazə yoxdur.',
  replyFailed: 'Cavab göndərilmədi.',
  notYourUnit: 'Bu çağırış sizin ekipaja aid deyil.',
} as const;

/** Words the server writes into calls (mockApi.js), all in the dictionary. */
export const CALL_WORDS = {
  unknownPerson: 'Naməlum şəxs',
  unknownPatient: 'Naməlum xəstə',
  noLocation: 'Məkan paylaşılmır',
  notShared: 'Paylaşılmır',
  noConditions: 'Qeyd yoxdur',
  byPhone: 'Telefonla',
  system: 'Sistem',
} as const;

// Notification templates (title / body). The frontend translates them and fills {params}.
export const NOTE = {
  inviteAccepted: { title: '{name} dəvəti qəbul etdi', body: 'SOS zamanı ona bildiriş gedəcək.' },
  linkApproved: { title: '{name} müraciətinizi təsdiqlədi', body: 'İndi o SOS göndərəndə Sizə bildiriş gələcək.' },
  joinRequested: { title: '{name} ailə dəvətinizə qoşulmaq istəyir', body: 'Ailə bölməsində təsdiqləyin.' }, // NEW (both)
  medicationDue: { title: 'Dərman vaxtıdır', body: '{name}, {dose}, {meal}. Saat {time}.' },
  courseEnds: { title: 'Müalicə bitir', body: 'Sabah {name} müalicəsinin son günüdür. Həkim uzadıbsa, Dərmanlar bölməsindən müddəti uzadın.' },
  // Calls (mockApi.js). The status notifications use domain/callStatus.ts → STATE_LABELS / CITIZEN_BODY.
  // Bodies: mock texts, not in the dictionary. A government SOS has no hospital yet (the dispatcher picks it later).
  callSent: { title: 'Çağırış göndərildi', body: '{service}, {hospital}.', bodyNoHospital: '{service}.' },
  callCancelled: { title: 'Çağırış ləğv edildi', body: 'Yenidən kömək lazım olsa, SOS göndərin.' },
  dispatcherMessage: { title: 'Dispetçerdən mesaj' }, // body: the message text itself, as in the mock
  hospitalisationDenied: { title: 'Yerə çatdı', body: 'Həkim yerində yardım göstərir.' },
  familyReply: { title: '{name}: {reply}', body: 'SOS bildirişinizə cavab verdi.' }, // title: mock text, not in the dictionary
  // To emergency contacts, on the SOS and every status change (title "{name}: {status}").
  familyStatus: { title: '{name}: {status}', sos: 'SOS göndərdi: {symptom}.', unit: 'Ekipaj {unit}.', hospital: 'Xəstəxana: {hospital}.', closed: 'Çağırış bağlandı.' },
} as const;

// Audit actions (AuditEntry.action), same strings as the mock.
export const AUDIT = {
  dispatcherInvited: 'Dispetçer dəvət edildi',
  managerInvited: 'Müdir dəvət edildi',
  teamChanged: 'Komanda dəyişdirildi',
  accountChanged: 'Hesab məlumatı dəyişdirildi',
  accountBlocked: 'Hesab bloklandı',
  accountActivated: 'Hesab aktivləşdirildi',
  passwordReset: 'Şifrə sıfırlandı',
  hospitalActivated: 'Xəstəxana aktivləşdirildi',
  hospitalDeactivated: 'Xəstəxana deaktiv edildi',
  emergencyChanged: 'Təcili qəbul statusu yeniləndi',
  bedsChanged: 'Boş yer sayı yeniləndi',
  unitToService: 'Ekipaj texniki baxışa göndərildi',
  unitBackInService: 'Ekipaj xəttə qaytarıldı',
  unitAdded: 'Yeni ekipaj əlavə edildi',
  tabletPassword: 'Planşet şifrəsi verildi', // NEW (audit only)
  reasonAdded: 'Yeni çağırış növü',
  reasonChanged: 'Çağırış növü dəyişdi', // NEW (audit only)
  recordAdded: 'Tibbi qeyd əlavə edildi', // NEW (audit only)
} as const;
