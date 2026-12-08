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
  nameRequired: 'Ad və soyadı yazın.', // NEW

  // Admin: hospitals and crews
  hospitalNotFound: 'Xəstəxana tapılmadı.',
  ambulanceNotFound: 'Ekipaj tapılmadı.',
  ambulanceExists: 'Bu kodla ekipaj artıq var.',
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
  reasonAdded: 'Yeni çağırış növü',
  reasonChanged: 'Çağırış növü dəyişdi', // NEW (audit only)
} as const;
