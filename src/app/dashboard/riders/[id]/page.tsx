import { requireAdminPage } from "@/lib/admin-access";
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { ACTIVE_STATUSES } from '@/lib/operations';
import { VEHICLE_LABEL } from '@/lib/constants';
import { StatusBadge } from '../../status-badge';
import { BanButton } from '../../ban-button';
import { readRiderCashActivity } from '@/lib/rider-cash-fees';
import { readRiderFeeTestActivity } from '@/lib/rider-fee-xendit-ledger';
import { RiderFeeLedger } from '@/components/rider-fee-ledger';
export default async function RiderProfile({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{remittancePage?:string|string[]}>}) {
  await requireAdminPage();
  const {id}=await params;
  const requested = Number((await searchParams).remittancePage ?? 1);
  const remittancePage = Number.isInteger(requested) && requested > 0 && requested <= 10000 ? requested : 1;
  const rider=await db.user.findUnique({where:{id},include:{riderProfile:true,riderPresence:true}});if(!rider||rider.role!=='RIDER') notFound();
  const [active,recent,reviews,completed,cancelled,total,fees]=await Promise.all([
    db.booking.findMany({where:{riderId:id,status:{in:ACTIVE_STATUSES}},orderBy:{createdAt:'desc'},take:50}),
    db.booking.findMany({where:{riderId:id,status:{in:['DELIVERED','CANCELLED']}},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:25}),
    db.customerReview.findMany({where:{riderId:id},include:{customer:{select:{name:true}},booking:{select:{refCode:true,type:true}}},orderBy:{createdAt:'desc'},take:20}),
    db.booking.count({where:{riderId:id,status:'DELIVERED'}}),db.booking.count({where:{riderId:id,status:'CANCELLED'}}),db.booking.count({where:{riderId:id}}),
    readRiderCashActivity(db,id,remittancePage),
  ]);
  const test = await readRiderFeeTestActivity(db,id,fees.outstanding);
  const stamp=(d:Date)=>d.toLocaleString('en-PH',{timeZone:'Asia/Manila'});
  const jobs=(items:typeof active)=><div className="ticket-list">{items.map(b=><Link className="card booking-mobile-card profile-job" href={`/dashboard/bookings/${b.id}`} key={b.id}><div className="booking-card-header"><strong>{b.refCode}</strong><StatusBadge status={b.status}/></div><p>{b.dropoffLabel}</p><span className="muted small">{b.type==='RIDE'?'Ride':'Delivery'} · ₱{b.totalFare.toFixed(2)} →</span></Link>)}</div>;
  return <div><Link className="muted small" href="/dashboard/riders">← Back to riders</Link><div className="page-heading" style={{marginTop:20}}><div><div className="eyebrow">RIDER PROFILE</div><h1>{rider.name}</h1><p className="muted small">{rider.email} · {rider.phone??'No phone supplied'}</p></div><BanButton userId={id} isBanned={rider.isBanned} userName={rider.name} userEmail={rider.email}/></div>
  <section className="card profile-header"><div><span className={`badge ${rider.isBanned?'badge-red':rider.riderPresence?.isOnline?'badge-green':'badge-gray'}`}>{rider.isBanned?'Restricted':rider.riderPresence?.isOnline?'Online':'Offline'}</span><p>{VEHICLE_LABEL[rider.riderProfile?.vehicleClass??'']??'Vehicle not set'} · {rider.riderProfile?.vehiclePlate??'No plate supplied'}</p>{rider.banReason&&<p className="error-message">{rider.banReason}</p>}</div><div><p className="muted small">Last location update</p><strong>{rider.riderPresence?.locationAt?stamp(rider.riderPresence?.locationAt):'No location recorded'}</strong><p className="muted small">Profile updated {stamp(rider.riderProfile?.updatedAt ?? rider.updatedAt)}</p></div></section>
  <div className="stat-grid" style={{margin:'20px 0'}}>{[['Completed',completed],['Cancelled',cancelled],['Assigned bookings',total],['Customer rating',(rider.riderProfile?.rating ?? 5).toFixed(1)+' / 5']].map(([label,value])=><div className="card" style={{padding:20}} key={label}><p className="muted small">{label}</p><strong style={{fontSize:26}}>{value}</strong></div>)}</div>
  <RiderFeeLedger id={id} name={rider.name} fees={fees} page={remittancePage} test={test}/>
  <div className="detail-grid"><section><h2>Current assignments</h2><p className="muted small">Up to 50 active bookings.</p>{active.length?jobs(active):<div className="card empty-state">No active assignments.</div>}</section><section><h2>Recent booking history</h2><p className="muted small">Latest 25 completed or cancelled bookings.</p>{recent.length?jobs(recent):<div className="card empty-state">No finished bookings yet.</div>}</section></div>
  <section style={{marginTop:24}}>
    <h2>Customer reviews</h2>
    <p className="muted small">Latest 20 reviews.</p>
    <div className="ticket-list">{reviews.map(r => <article className="card conversation" key={r.id}>
      <div className="booking-card-header">
        <strong>★ {r.rating}/5 · {r.customer.name}</strong>
        <Link className="muted small" href={`/dashboard/bookings/${r.bookingId}`}>{r.booking.refCode} →</Link>
      </div>
      {r.comment && <p style={{whiteSpace:'pre-wrap'}}>{r.comment}</p>}
      <div className="booking-card-header">
        <span className={`badge ${r.booking.type === 'RIDE' ? 'badge-green' : 'badge-amber'}`}>{r.booking.type === 'RIDE' ? 'Passenger ride' : 'Delivery'}</span>
        <time className="muted small" dateTime={r.createdAt.toISOString()}>{stamp(r.createdAt)}</time>
      </div>
    </article>)}</div>
    {!reviews.length && <div className="card empty-state">No reviews yet.</div>}
  </section></div>;
}
