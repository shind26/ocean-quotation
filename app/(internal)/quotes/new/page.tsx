import QuotationEditor from '@/components/QuotationEditor';
import { emptyQuotation } from '@/lib/quotations/defaults';
import { companyIdentity, requireUser } from '@/lib/quotations/server';
import { saveQuotation } from '@/lib/quotations/actions';
export default async function NewQuote() {
  const { user } = await requireUser();
  return <QuotationEditor initialValues={{ ...emptyQuotation(), sales_person: user.user_metadata?.full_name || user.email || '' }} company={companyIdentity()} onSave={saveQuotation} />;
}
