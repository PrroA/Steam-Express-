import '../styles/globals.css';
import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import Footer from '../components/Footer';
import { Header } from '@/components/Header';

export default function App({ Component, pageProps }) {
  const router = useRouter();

  useEffect(() => {
    const protectedPathPattern = /^\/(cart|library|orders|wishlist|profile|admin)(\/.*)?$/;
    if (!protectedPathPattern.test(router.pathname)) {
      return;
    }

    const token = localStorage.getItem('token');
    if (!token) {
      const redirectPath = encodeURIComponent(router.asPath);
      router.replace(`/login?redirect=${redirectPath}`);
    }
  }, [router]);

  return (
    <>
      <ToastContainer />
      <Header />
      <Component {...pageProps} />
      <Footer />
    </>
  );
}
