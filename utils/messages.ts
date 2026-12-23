export const errorMSG = {
  unauthorized: "دسترسی غیرمجاز. لطفاً وارد شوید.",
  sessionExpired: "لطفا ابتدا وارد حساب کاربری شوید",
  authUnavailable: "ارتباط با سرور برقرار نشد. چند لحظه بعد دوباره تلاش کنید.",
  accountInactive: "حساب کاربری شما غیرفعال است.",
  passwordTooShort: "رمز عبور باید حداقل ۸ حرف باشد.",
  personHasRecords:
    "این شخص واحد، سابقه، شارژ یا پرداخت ثبت‌شده دارد و حذف نمی‌شود.",
  personInElection:
    "این شخص در یک انتخابات ثبت شده است (رأی‌دهنده، نامزد، بازرس، وکیل یا مسئول برگزاری) و حذف نمی‌شود.",
  cannotDeactivateSelf: "نمی‌توانید حساب کاربری خودتان را غیرفعال کنید.",
  cannotDeleteSelf: "نمی‌توانید حساب کاربری خودتان را حذف کنید.",
  lastAdmin:
    "این شخص تنها مدیر فعال سامانه است. ابتدا شخص دیگری را مدیر کنید.",
  noPermission: "شما مجوز انجام این عمل را ندارید.",
  invalidInput: "داده‌های ورودی نامعتبر است.",
  invalidPassword: "رمز عبور فعلی اشتباه است",
  userNotFound: "کاربر یافت نشد.",
  unknownError: "یک خطای ناشناخته رخ داد.",
  duplicateId: "شماره شناسایی قبلاً وجود دارد.",
  duplicatePlaque: "شماره پلاک قبلاً وجود دارد.",
  personIdNotFound: "شخصی با این شناسه یافت نشد.",
  shopIdNotFound: "فروشگاهی با این شناسه یافت نشد.",
  noPersonsFound: "هیچ شخصی مطابق با فیلترهای داده شده یافت نشد.",
  errorOnUpdatePerson: "ثبت تغییرات ناموفق بود",
  ownerNotFound: "مالک یافت نشد.",
  renterNotFound: "مستاجر یافت نشد.",
  shopNotFound: "فروشگاه مشخص شده وجود ندارد.",
  personNotFound: "شخص مشخص شده وجود ندارد.",
  noActiveRental: "فروشگاه اجاره فعال ندارد.",
  invalidEndDate: "تاریخ شروع نمی‌تواند قبل از تاریخ شروع دوره فعلی باشد.",
  invalidStartDate: "تاریخ پایان نمی‌تواند قبل از تاریخ شروع دوره فعلی باشد.",
  noActiveOwnership: "مالکیت فعالی برای فروشگاه یافت نشد.",
  incorrectStatus: "هیچ دوره فعال یا غیرفعالی برای فروشگاه یافت نشد.",
  shopInactiveCannotRent:
    "این واحد غیرفعال است. برای اجاره دادن، ابتدا آن را فعال کنید.",
  invalidDateRange: "تاریخ‌ها نامعتبر هستند.",
  noRelevantHistory: "تاریخی در این محدوده یافت نشد.",
  noChargeGenerated: "هیچ شارژی ایجاد نشد.",
  shopChargeReferenceNotFound: "مرجع شارژ واحد یافت نشد.",
  operationCreationFailed: "ایجاد عملیات ناموفق بود.",
  chargeCreationFailed: "ایجاد شارژ ناموفق بود.",

  invalidAmount: "مقدار وارد شده نامعتبر است.",
  invalidReferenceAmount: "مبلغ‌های مرجع باید عدد صحیح، نامنفی و حداکثر ۲٬۱۴۷٬۴۸۳٬۶۴۷ ریال باشند.",
  invalidBankId: "کد تراکنش نامعتبر است",
  txAlreadyExist:"تراکنش قبلا ثبت شده است",
  bankTxNotFound: "تراکنش بانکی یافت نشد.",
  costNeedsWithdrawal: "فقط برداشت‌های بانکی را می‌توان به‌عنوان هزینه ثبت کرد.",
  costAmountTooLarge: "مبلغ این تراکنش بیشتر از حد مجاز برای ثبت هزینه است.",

  paymentNotFound: "پرداخت یافت نشد.",
  operationNotFound: "عملیات یافت نشد.",
  operationAlreadyUndone: "این عملیات قبلاً حذف شده است.",

  noRelatedShopFound: "هیچ فروشگاهی برای کاربر یافت نشد.",
  somethingWentWrong: "خطایی پیش آمده است",

  neitherStartDateNorEndDate: "تاریخ شروع یا پایان ندارد.",
  historyNotFound: "تاریخچه یافت نشد.",
  shopIdMismatch: "شناسه فروشگاه مطابقت ندارد.",
  // پارکینگ و تابلو فهرست شارژ ماهانه ندارند؛ انتقال به ماهانه یعنی حذف شدن از
  // همه فهرست‌های مانده حساب، نه جابه‌جا شدن بین آنها.
  monthlyBucketUnavailable:
    "برای این نوع واحد فهرست شارژ ماهانه وجود ندارد و پرداخت باید مالکانه بماند.",
  chargeNotFound: "شارژ یافت نشد.",

  // انتخابات
  notElectionInspector: "شما بازرس این انتخابات نیستید.",
  electionHasNoInspectors: "این انتخابات هنوز بازرسی ندارد.",
  inspectorKeyMissing: "یکی از بازرسان هنوز کلید خود را نساخته است.",
  invalidInspectorKey: "کلید عمومی بازرس نامعتبر است.",
  votingLinkInvalid: "این لینک معتبر نیست",
  votingSessionExpired:
    "زمان شما به پایان رسیده است. لطفاً لینک رأی‌گیری را دوباره باز کنید.",
  electionNotAcceptingVotes: "رأی‌گیری در حال حاضر باز نیست.",
  electionNotFound: "انتخابات یافت نشد.",
  electionNotDraft:
    "انتخابات شروع شده است و این بخش دیگر قابل تغییر نیست.",
  electionLockedFields:
    "پس از شروع انتخابات فقط «توضیح» و «پایان رأی‌گیری» قابل تغییرند.",
  electionWeightingLocked:
    "وزن رأی هنگام شروع انتخابات در فهرست رأی‌دهندگان ثابت شده و دیگر تغییر نمی‌کند.",
  electionCloseOnlyExtend:
    "پس از شروع، زمان پایان فقط می‌تواند تمدید شود، نه جلو بیاید.",
  electionNotEditable: "این انتخابات دیگر قابل ویرایش نیست.",
  electionCloseTimePassed:
    "زمان رأی‌گیری تمام شده است؛ انتخابات را ببندید. تمدید پس از پایان ممکن نیست.",
  electionCloseBeforeOpen: "پایان رأی‌گیری باید بعد از شروع آن باشد.",
  electionCannotCancel:
    "انتخاباتی که نتایجش منتشر شده یا قبلاً لغو شده، لغو نمی‌شود.",
  cancelReasonRequired: "دلیل لغو را بنویسید.",
  // Close and count, results, log (ELEC-09, ELEC-11, ELEC-12)
  electionNotOpen: "این انتخابات در جریان نیست.",
  electionCloseTooEarly:
    "زمان رأی‌گیری هنوز تمام نشده است؛ «بستن و شمارش» پس از پایان آن ممکن است.",
  electionCloseChanged:
    "بستن انجام نشد: انتخابات دیگر در جریان نیست یا زمان پایانش تغییر کرده است. صفحه را تازه کنید.",
  ballotShuffleMismatch:
    "بازنویسی برگه‌ها کامل نشد و هیچ تغییری ذخیره نشد. دوباره امتحان کنید.",
  resultsHidden: "نتایج تا بسته شدن انتخابات پنهان است، حتی برای مدیران.",
  // Publishing (ELEC-10)
  electionNotClosed: "فقط انتخاباتی که بسته و شمرده شده است منتشر می‌شود.",
  electionPublishChanged:
    "انتشار انجام نشد: وضعیت انتخابات تغییر کرده است. صفحه را تازه کنید.",
  receiptsNotPublished: "بررسی کد رهگیری پس از انتشار نتایج ممکن است.",
  electionNotStarted: "این بخش پس از شروع انتخابات در دسترس است.",
  raceNotFound: "بخش یافت نشد.",
  raceSeatsMin: "تعداد کرسی باید دست‌کم ۱ باشد.",
  raceMaxChoicesMin: "حداکثر انتخاب باید دست‌کم ۱ باشد.",
  raceAlternatesMin: "تعداد علی‌البدل نمی‌تواند منفی باشد.",
  raceTitleRequired: "عنوان بخش را بنویسید.",
  reorderMismatch: "فهرست ترتیب با فهرست فعلی نمی‌خواند. صفحه را تازه کنید.",
  inspectorAlready: "این شخص همین حالا بازرس این انتخابات است.",
  inspectorIsCandidate:
    "این شخص نامزد همین انتخابات است و نمی‌تواند بازرس آن باشد.",
  inspectorIsNominator:
    "این شخص مالکی است که برای همین انتخابات نماینده‌ای نامزد کرده و نمی‌تواند بازرس آن باشد.",
  inspectorDefaultPassword:
    "رمز عبور این شخص هنوز رمز پیش‌فرض (شماره‌ی موبایلش) است. اول باید وارد حساب شود و رمزش را عوض کند؛ بعد دوباره اضافه‌اش کنید.",
  inspectorInactive: "حساب این شخص غیرفعال است.",
  inspectorNotFound: "بازرس یافت نشد.",
  candidateNotFound: "نامزد یافت نشد.",
  candidateOwnerNotVoter:
    "این شخص مالک هیچ واحد فعال تجاری یا اداری نیست.",
  candidateDuplicateOwner:
    "این مالک در این بخش نامزد دارد. هر مالک در هر بخش فقط یک نامزد دارد.",
  candidateIsInspector:
    "این شخص بازرس همین انتخابات است و نمی‌تواند نامزد یا نماینده باشد.",
  candidateOwnerIsInspector:
    "این مالک بازرس همین انتخابات است و نمی‌تواند نامزدی معرفی کند.",
  candidatePersonInRace: "این شخص همین حالا در این بخش نامزد است.",
  representativeTaken:
    "این شخص در این انتخابات نماینده‌ی مالک دیگری است. هر نماینده فقط یک مالک را نمایندگی می‌کند.",
  representativeIsOwner:
    "نماینده نمی‌تواند خود مالک باشد؛ «خود مالک» را انتخاب کنید.",
  representativeRequired: "نماینده را انتخاب کنید یا شخص جدید وارد کنید.",
  mandateRequired:
    "تاریخ و امضاکننده‌ی نامه‌ی نمایندگی را وارد کنید.",
  mandateNotArchived: "اصل نامه را بایگانی کنید و تیک بزنید.",
  representativeIdExists:
    "شخصی با این کد ملی وجود دارد؛ او را از «شخص موجود» انتخاب کنید.",
  candidateAlreadyWithdrawn: "این نامزد قبلاً انصراف داده است.",
  withdrawOnlyOpen: "انصراف نامزد فقط وقتی انتخابات در جریان است ممکن است.",
  withdrawReasonRequired: "دلیل انصراف را بنویسید.",
  electionNoRaces: "این انتخابات هیچ بخشی ندارد؛ پیش از شروع دست‌کم یک بخش بسازید.",
  electionClosesInPast:
    "زمان پایان رأی‌گیری گذشته است؛ پیش از شروع آن را در «تنظیمات» عوض کنید.",
  electionNoVoters:
    "هیچ مالک واحد فعال تجاری یا اداری پیدا نشد؛ فهرست رأی‌دهندگان خالی است.",
  inspectorKeyOnlyDraft:
    "کلید فقط پیش از شروع انتخابات ساخته یا عوض می‌شود.",
  inspectorKeyHasPrivate:
    "این کلید نیمه‌ی خصوصی دارد. نیمه‌ی خصوصی هرگز به سرور فرستاده نمی‌شود.",
  linksOnlyOpen: "لینک‌ها فقط وقتی انتخابات در جریان است فرستاده یا عوض می‌شوند.",
  voterNotFound: "رأی‌دهنده یافت نشد.",
  voterAlreadyVoted: "این مالک رأی داده است؛ لینک او دیگر به کاری نمی‌آید.",
  voterNoMobile: "این مالک شماره‌ی موبایل معتبر ندارد.",
  linkChanged:
    "لینک این مالک همین الان عوض شد. صفحه را تازه کنید و دوباره امتحان کنید.",
  reissueReasonRequired: "دلیل ساخت لینک جدید را بنویسید.",
  invalidNewMobile: "شماره‌ی موبایل جدید درست نیست (مثلاً ۰۹۱۲۳۴۵۶۷۸۹).",
  siteUrlMissing:
    "نشانی سایت (NEXT_PUBLIC_SITE_URL) در تنظیمات سرور نیست یا درست نیست؛ بدون آن لینک رأی ساخته نمی‌شود.",
  smsExportEmpty: "در این فهرست کسی با موبایل معتبر نیست.",
  // Voting (ELEC-07, ELEC-08)
  nationalIdRequired: "کد ملی را وارد کنید.",
  nationalIdInvalid: "کد ملی فقط از رقم تشکیل می‌شود.",
  birthDateRequired: "تاریخ تولد را کامل انتخاب کنید.",
  birthDateInvalid: "این تاریخ تولد درست نیست.",
  declarationRequired: "برای ادامه، متن اعلام را تأیید کنید.",
  identityRequired:
    "پیش از ثبت رأی، فرم کد ملی و تاریخ تولد را پر کنید. صفحه را تازه کنید.",
  alreadyVoted: "رأی شما قبلاً ثبت شده است.",
  voteAnnulled: "رأی شما توسط بازرس باطل شده است.",
  ballotIncomplete:
    "برای هر بخش کسی را انتخاب کنید یا «رأی سفید» را بزنید.",
  ballotTooManyChoices: "در یکی از بخش‌ها بیش از حد مجاز انتخاب شده است.",
  ballotBlankWithChoices: "رأی سفید با انتخاب نامزد در یک بخش جمع نمی‌شود.",
  ballotDuplicateChoice: "یک نامزد دو بار انتخاب شده است.",
  ballotInvalidCandidate: "نامزد انتخاب‌شده در این بخش نیست.",
  ballotWithdrawnCandidate:
    "یکی از نامزدهای انتخاب‌شده انصراف داده است. صفحه را تازه کنید.",
  ballotNotSaved: "ثبت رأی انجام نشد. دوباره امتحان کنید.",
  documentNotSeen: "تیک «مدرک شناسایی رؤیت شد» را بزنید.",
  documentTypeRequired: "نوع مدرک شناسایی را انتخاب کنید.",
  documentNumberRequired: "شماره‌ی مدرک شناسایی را وارد کنید.",
  proxyDocRequired: "شماره، تاریخ و دفترخانه‌ی وکالت‌نامه را وارد کنید.",
  proxyDocNotArchived:
    "وکالت‌نامه را بایگانی کنید و تیک «اصل یا کپی وکالت‌نامه در دفتر بایگانی شد» را بزنید.",
  proxyRepresentativeRequired: "نماینده (وکیل) را انتخاب کنید یا مشخصاتش را وارد کنید.",
  proxyRepresentativeIsOwner: "نماینده نمی‌تواند خود مالک باشد.",
  representativeIdTaken:
    "شخصی با این کد ملی در سامانه هست؛ او را از جست‌وجو انتخاب کنید.",
  // Voter record, evidence and annulment (ELEC-14)
  referNoteRequired: "یادداشتی برای بازرس بنویسید (دست‌کم ۳ نویسه).",
  referOnlyAfterOpen:
    "ارجاع به بازرس فقط از شروع رأی‌گیری تا بستن انتخابات ممکن است.",
  evidenceResultRequired: "نتیجه‌ی بررسی را انتخاب کنید.",
  evidenceNone: "این رأی‌دهنده شواهد هویتی ثبت نکرده است.",
  ballotCheckMismatch:
    "این کلید برگه‌ی این رأی‌دهنده را باز نمی‌کند، یا برگه با اثر ثبت‌شده هنگام رأی جور نیست.",
  annulReasonTooShort: "دلیل ابطال را دست‌کم در ۱۰ نویسه بنویسید.",
  annulNotAllowed:
    "ابطال یا لغو ابطال فقط تا وقتی انتخابات در جریان است ممکن است، نه پس از بستن، انتشار نتایج یا لغو.",
  revoteOnlyWhileVoting:
    "رأی مجدد فقط تا پایان رأی‌گیری معنا دارد. ابطال را بدون رأی مجدد ثبت کنید.",
  voterHasNoVote: "این رأی‌دهنده رأیی ندارد که باطل شود.",
  voteAlreadyAnnulled: "رأی این رأی‌دهنده قبلاً باطل شده است.",
  voteNotAnnulled: "رأی این رأی‌دهنده باطل نشده است.",
  revoteAlreadyUsed:
    "این مالک با لینک جدید دوباره رأی داده است؛ ابطال قبلی دیگر لغو نمی‌شود.",
  annulChanged: "وضعیت این رأی‌دهنده همین الان عوض شد. صفحه را تازه کنید.",
};

export const successMSG = {
  identitySubmitted: "ثبت شد. اکنون برگه‌ی رأی را پر کنید.",
  ballotCast: "رأی شما ثبت شد.",
  officeVoteCast: "رأی ثبت شد.",
  chargeUpdated: "شارژ با موفقیت به‌روزرسانی شد.",
  personAdded: "شخص با موفقیت اضافه شد.",
  personDeactivated: "شخص غیرفعال شد.",
  personDeleted: "شخص با موفقیت حذف شد.",
  personUpdated: "شخص با موفقیت به‌روزرسانی شد.",
  personIdFound: "شخص با موفقیت یافت شد.",
  userVerified: "کاربر با موفقیت تأیید شد.",
  actionSucceeded: "عملیات با موفقیت انجام شد.",
  personsFound: "اشخاص با موفقیت یافت شدند.",
  passwordUpdted: "رمز عبور شما با موفقیت تغییر یافت",

  shopAdded: "فروشگاه با موفقیت اضافه شد.",
  shopsFound: "فروشگاه‌ها با موفقیت یافت شدند.",
  shopIdFound: "فروشگاه با موفقیت یافت شد.",
  shopUpdated: "فروشگاه با موفقیت به‌روزرسانی شد.",

  shopHistoryAdded: "ورودی تاریخچه فروشگاه با موفقیت اضافه شد.",
  shopHistoryFound: "تاریخچه فروشگاه با موفقیت یافت شد.",

  chargesCreated: "شارژ با موفقیت ایجاد شد.",
  chargeCreated: "شارژ یک واحد ایجاد شد.",
  referenceCreated: "مرجع شارژ با موفقیت ایجاد شد.",
  chargesFound: "شارژها با موفقیت یافت شدند.",

  paymentCreated: "پرداخت با موفقیت اضافه شد.",
  paymentDeleted: "پرداخت با موفقیت حذف شد.",
  paymentFinded: "پرداخت با موفقیت یافت شد.",
  paymentUpdated: "پرداخت با موفقیت به‌روزرسانی شد.",

  balancesFound: "حساب با موفقیت یافت شد",

  costAdded: "هزینه با موفقیت اضافه شد",
  incomeAdded: "درآمد با موفقیت اضافه شد",

  personsAndShopsAdded: "اشخاص و فروشگاهها با موفقیت اضافه شد",
  historyUpdated: "تاریخچه با موفقیت به‌روزرسانی شد.",

  electionCreated: "انتخابات به‌صورت پیش‌نویس ساخته شد.",
  electionUpdated: "تنظیمات انتخابات ذخیره شد.",
  electionCancelled: "انتخابات لغو شد.",
  raceSaved: "بخش ذخیره شد.",
  raceDeleted: "بخش حذف شد.",
  orderSaved: "ترتیب ذخیره شد.",
  inspectorAdded: "بازرس اضافه شد.",
  inspectorRemoved: "بازرس حذف شد.",
  candidateAdded: "نامزد ثبت شد.",
  candidateUpdated: "اطلاعات نامزد ذخیره شد.",
  candidateDeleted: "نامزد حذف شد.",
  candidateWithdrawn: "انصراف نامزد ثبت شد.",
  electionOpened: "انتخابات شروع شد و لینک‌های شخصی ساخته شدند.",
  electionClosed: "رأی‌گیری بسته شد و آرا شمرده شد.",
  resultsPublished: "نتایج منتشر شد و در بخش اخبار پنل مالکان اعلام شد.",
  inspectorKeySet: "نیمه‌ی عمومی کلید شما ذخیره شد.",
  linkCopied: "پیام کپی شد. این کپی با نام شما در گزارش ثبت شد.",
  linkReissued: "لینک جدید ساخته شد. لینک قبلی دیگر کار نمی‌کند.",
  linksExported: "فایل ساخته شد. این خروجی با نام شما در گزارش ثبت شد.",
  voterReferred: "به بازرسان ارجاع شد. این ارجاع با نام شما در گزارش ثبت شد.",
  evidenceReviewed: "نتیجه‌ی بررسی ثبت شد (بدون مقادیر).",
  voteAnnulled: "رأی باطل شد.",
  voteAnnulledRevote: "رأی باطل شد و لینک جدیدی برای مالک ساخته شد (هنوز ارسال نشده).",
  voteRestored: "ابطال لغو شد و رأی دوباره شمرده می‌شود.",
  historyUpdatedChargesKept:
    "تاریخچه به‌روزرسانی شد، اما در برخی دوره‌ها هیچ فردی در واحد نبود و شارژ آن دوره‌ها بدون تغییر باقی ماند.",
};
