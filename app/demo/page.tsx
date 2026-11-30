import QuotationEditor from '@/components/QuotationEditor';
import { demoQuotation } from '@/lib/quotations/demo';
import { companyIdentity } from '@/lib/quotations/server';
export const dynamic = 'force-dynamic';
export default function Demo() { return <QuotationEditor initialValues={demoQuotation()} company={companyIdentity()} quoteCode="DEMO-2026-001" demo />; }
