// Groups are non-posting labels; only existing expense category IDs carry accounting amounts.
export const EXPENSE_GROUPS = [
  {
    "code": "rent",
    "fixed": true,
    "en": "Rent",
    "ar": "الإيجارات",
    "fa": "کرایه‌ها"
  },
  {
    "code": "payroll",
    "fixed": true,
    "en": "Payroll",
    "ar": "الرواتب والأجور",
    "fa": "معاشات"
  },
  {
    "code": "subscriptions",
    "fixed": true,
    "en": "Subscriptions",
    "ar": "الاشتراكات",
    "fa": "اشتراک‌ها"
  },
  {
    "code": "insurance",
    "fixed": true,
    "en": "Insurance",
    "ar": "التأمين",
    "fa": "بیمه"
  },
  {
    "code": "licenses",
    "fixed": true,
    "en": "Licenses",
    "ar": "التراخيص والرسوم",
    "fa": "جوازها و عوارض"
  },
  {
    "code": "maintenance_contracts",
    "fixed": true,
    "en": "Maintenance contracts",
    "ar": "عقود الصيانة",
    "fa": "قراردادهای نگهداری"
  },
  {
    "code": "administration",
    "fixed": true,
    "en": "Administration",
    "ar": "الخدمات الإدارية",
    "fa": "خدمات اداری"
  },
  {
    "code": "depreciation",
    "fixed": true,
    "en": "Depreciation",
    "ar": "الإهلاك",
    "fa": "استهلاک"
  },
  {
    "code": "other_fixed",
    "fixed": true,
    "en": "Other fixed",
    "ar": "مصروفات ثابتة أخرى",
    "fa": "سایر مصارف ثابت"
  },
  {
    "code": "utilities",
    "fixed": false,
    "en": "Utilities",
    "ar": "الكهرباء والمياه",
    "fa": "برق و آب"
  },
  {
    "code": "fuel",
    "fixed": false,
    "en": "Fuel and energy",
    "ar": "الوقود والطاقة",
    "fa": "سوخت و انرژی"
  },
  {
    "code": "cleaning",
    "fixed": false,
    "en": "Cleaning",
    "ar": "النظافة والتعقيم",
    "fa": "نظافت"
  },
  {
    "code": "transport",
    "fixed": false,
    "en": "Transport",
    "ar": "النقل والتوصيل",
    "fa": "حمل و نقل"
  },
  {
    "code": "repairs",
    "fixed": false,
    "en": "Repairs",
    "ar": "الصيانة والإصلاح",
    "fa": "ترمیمات"
  },
  {
    "code": "marketing",
    "fixed": false,
    "en": "Marketing",
    "ar": "التسويق والإعلانات",
    "fa": "بازاریابی"
  },
  {
    "code": "staff",
    "fixed": false,
    "en": "Staff expenses",
    "ar": "مصروفات الموظفين",
    "fa": "مصارف کارمندان"
  },
  {
    "code": "supplies",
    "fixed": false,
    "en": "Operating supplies",
    "ar": "المستلزمات التشغيلية",
    "fa": "لوازم عملیاتی"
  },
  {
    "code": "bank_fees",
    "fixed": false,
    "en": "Bank fees",
    "ar": "العمولات البنكية",
    "fa": "کارمزد بانکی"
  },
  {
    "code": "delivery_fees",
    "fixed": false,
    "en": "Delivery platform fees",
    "ar": "عمولات تطبيقات التوصيل",
    "fa": "کارمزد پلتفرم تحویل"
  },
  {
    "code": "hospitality",
    "fixed": false,
    "en": "Hospitality",
    "ar": "الضيافة",
    "fa": "پذیرایی"
  },
  {
    "code": "stationery",
    "fixed": false,
    "en": "Stationery",
    "ar": "القرطاسية والمطبوعات",
    "fa": "قرطاسیه"
  },
  {
    "code": "emergency",
    "fixed": false,
    "en": "Emergency expenses",
    "ar": "المصروفات الطارئة",
    "fa": "مصارف اضطراری"
  },
  {
    "code": "other_variable",
    "fixed": false,
    "en": "Other variable",
    "ar": "مصروفات متغيرة أخرى",
    "fa": "سایر مصارف متغیر"
  }
];
export const expenseGroupsForType = fixed => EXPENSE_GROUPS.filter(g => g.fixed === fixed);
export const expenseGroupLabel = (code, lang) => {
  const group = EXPENSE_GROUPS.find(g => g.code === code);
  return group ? group[lang] || group.en : '';
};
export function expenseGroupField(code, fixed) {
  if (!code) return null;
  if (!expenseGroupsForType(fixed).some(g => g.code === code)) throw new Error('Invalid expense group for accounting type.');
  return code;
}
export const expenseCategoryPath = (cat, lang) => {
  if (!cat) return '';
  const name = (lang === 'ar' ? cat.name_ar : lang === 'fa' ? cat.name_fa : null) || cat.name;
  const group = expenseGroupLabel(cat.expense_group_code, lang);
  return group ? group + ' / ' + name : name;
};
