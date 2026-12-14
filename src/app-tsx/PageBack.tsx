import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

export function PageBack() {
  const { state } = useLocation();
  const navigate = useNavigate();

  return state?.backToPreviousPage === true ? (
    <button className="btn secondary" type="button" onClick={() => navigate(-1)}>
      <ArrowLeft aria-hidden="true" /> Back
    </button>
  ) : (
    <Link className="btn secondary" to="/">
      <ArrowLeft aria-hidden="true" /> Home
    </Link>
  );
}
