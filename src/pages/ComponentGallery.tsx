import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { useToast } from '../components/Toast'
import {
  BlacklistedTag, Button, Chips, CompanyChip, CompanyChips, DateText, KpiTile, LinkRow, MoneyText, Panel, SearchBox,
  StatusPill, Table, type Status,
} from '../components/ui'

// Development-only page (/dev/components) that shows every shared component,
// so the design can be checked against docs/credit-book-prototype.html.
const statuses: Status[] = ['Paid', 'Partly paid', 'Pending', 'Overdue', 'Cancelled', 'In hand', 'Deposited', 'Cleared', 'Bounced']

export default function ComponentGallery() {
  const [chip, setChip] = useState('All')
  const [search, setSearch] = useState('')
  const [confirming, setConfirming] = useState(false)
  const toast = useToast()

  return <div className="page">
    <div className="page-head">
      <div><h1>Components</h1><p>Every shared component, for design checks.</p></div>
      <div className="actions">
        <Button icon="plus">New bill</Button>
        <Button variant="primary" icon="plus">Record payment</Button>
      </div>
    </div>

    <div className="kpis">
      <KpiTile label="Money to collect" value={<MoneyText value={123_456_00} />} sub="42 open bills" />
      <KpiTile label="Overdue" tone="bad" value={<MoneyText value={45_000_00} />} sub="Oldest 63 days late" />
      <KpiTile label="Credit limit used" tone="warn" value="84%" sub="Rs 378,000.00 of Rs 450,000.00" />
      <KpiTile label="Uncleared cheques" value={<MoneyText value={12_500_00} />} sub="3 cheques" />
    </div>

    <div className="alert" role="alert">2 bounced cheques to collect again <a href="#cheques">View ›</a></div>

    <Panel title="Bills" titleId="gallery-bills" viewAll="/bills">
      <div className="toolbar">
        <SearchBox label="Search bill no or customer" value={search} onChange={setSearch} />
        <Chips label="Status" value={chip} onChange={setChip} options={[
          { value: 'All', label: 'All', count: 64 }, { value: 'Pending', label: 'Pending', count: 21 },
          { value: 'Partly paid', label: 'Partly paid', count: 9 }, { value: 'Overdue', label: 'Overdue', count: 12 },
          { value: 'Paid', label: 'Paid', count: 22 },
        ]} />
      </div>
      <Table label="Bills">
        <thead><tr><th>Bill no</th><th>Customer</th><th>Company</th><th>Due date</th><th className="r">Amount</th><th>Status</th><th /></tr></thead>
        <tbody>
          {statuses.map((status, index) => <LinkRow key={status} to="/bills" className={status === 'Cancelled' ? 'struck' : undefined}>
            <th scope="row">BL-00012{index}<span className="sub">RG-2431{index}</span></th>
            <td>Sampath Stores<span className="sub">Kurunegala</span></td>
            <td><CompanyChip name="Raigam" /></td>
            <td><DateText value="2026-12-01" /><span className="sub tag bad">12 days overdue</span></td>
            <td className="r"><MoneyText value={48_500_00 + index * 100} /></td>
            <td><StatusPill status={status} /></td>
            <td className="r"><Button>Deposit</Button></td>
          </LinkRow>)}
        </tbody>
        <tfoot><tr><td colSpan={4}>Total</td><td className="r"><MoneyText value={436_536_00} /></td><td colSpan={2} /></tr></tfoot>
      </Table>
    </Panel>

    <div className="grid2">
      <Panel title="Details" titleId="gallery-meta">
        <div className="panel-b">
          <dl className="meta">
            <div><dt>Bill date</dt><dd><DateText value="2026-11-01" /></dd></div>
            <div><dt>Due date</dt><dd><DateText value="2026-12-01" /></dd></div>
            <div><dt>Companies</dt><dd><CompanyChips names={['Raigam', 'Prima']} /></dd></div>
            <div><dt>Tags</dt><dd className="co-list"><BlacklistedTag /><BlacklistedTag companies={['Prima']} /></dd></div>
          </dl>
          <div className="usage" style={{ marginTop: 16 }}><div className="track"><i className="a" style={{ width: '84%', background: 'var(--warn)' }} /></div><span>84%</span></div>
        </div>
      </Panel>
      <Panel title="History" titleId="gallery-history">
        <div className="panel-b">
          <ul className="timeline">
            <li><span className="dot acc" /><div>Bill issued for Rs 48,500.00<small>01/11/2026 · Raigam</small></div></li>
            <li><span className="dot warn" /><div>Cheque received Rs 20,000.00<small>10/11/2026 · BOC · No 402188</small></div></li>
            <li><span className="dot bad" /><div>Cheque bounced<small>14/11/2026 · Refer to drawer</small></div></li>
          </ul>
        </div>
      </Panel>
    </div>

    <Panel title="By company" titleId="gallery-cobars">
      <div className="panel-b cobars">
        <div><div className="cobar-top"><span>Raigam</span><span className="money">Rs 120,000.00</span></div>
          <div className="track"><i className="a" style={{ width: '65%' }} /><i className="b" style={{ width: '35%' }} /></div></div>
        <div className="legend"><span><i style={{ background: 'var(--bar-a)' }} />Not yet due</span><span><i style={{ background: 'var(--bar-b)' }} />Overdue</span></div>
      </div>
    </Panel>

    <div className="actions">
      <Button onClick={() => toast('Bill BL-000124 added for Sampath Stores.')}>Show toast</Button>
      <Button variant="danger" onClick={() => setConfirming(true)}>Cancel bill</Button>
    </div>
    <ConfirmDialog open={confirming} title="Cancel bill BL-000124?" confirmLabel="Cancel bill" danger reasonLabel="Reason"
      onConfirm={() => { setConfirming(false); toast('Bill cancelled.') }} onClose={() => setConfirming(false)}>
      <p>Sampath Stores · Raigam · Rs 48,500.00. The bill stays visible, struck through.</p>
    </ConfirmDialog>
  </div>
}
