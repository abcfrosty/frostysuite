// True when the companion handed this app to a phone at home (companion/src/phone.rs).
const onPhone: boolean = (globalThis as { glassPhone?: boolean }).glassPhone === true;

export default onPhone;
