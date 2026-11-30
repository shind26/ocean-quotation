import CustomerView from '@/components/CustomerView';
import { demoCustomerQuotation } from '@/lib/quotations/demo';
import { companyIdentity } from '@/lib/quotations/server';
export const dynamic = 'force-dynamic';
export default function CustomerDemo() { return <main className="customer-page"><CustomerView quotation={demoCustomerQuotation()} company={companyIdentity()} demo /></main>; }
