import { SiteHeader } from '@/src/components/layout/SiteHeader';

interface NavbarProps {
  onOpenInquiry?: () => void;
  onOpenPortal?: () => void;
  onOpenPlanner?: () => void;
  onOpenInfoCenter?: () => void;
}

export function Navbar(_props: NavbarProps) {
  return <SiteHeader variant="hero" showInquiryCta />;
}
