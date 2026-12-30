interface FooterProps {
  onOpenInquiry: () => void;
}

export function Footer({ onOpenInquiry }: FooterProps) {
  return (
    <footer className="bg-burgundy-deep text-cream on-dark">
      <div className="max-w-[1280px] mx-auto px-5 sm:px-8 pt-16 pb-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-line-dark">
          {/* Brand Column */}
          <div className="md:col-span-5">
            <a href="#top" className="font-editorial text-3xl font-semibold tracking-tight text-cream">
              India Visit
            </a>
            <p className="mt-4 text-sm text-cream/75 leading-relaxed max-w-sm">
              A considered international travel concierge helping foreign travellers
              plan, understand, and experience India with calm guidance, cultural
              respect, and transparent standards.
            </p>
            <button
              type="button"
              onClick={onOpenInquiry}
              className="mt-6 inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-terracotta text-cream text-sm font-medium hover:bg-terracotta-dark transition-colors cursor-pointer min-h-[44px]"
            >
              Start a Journey Inquiry
            </button>
          </div>

          {/* Navigation Column */}
          <div className="md:col-span-3">
            <h3 className="text-sm font-semibold text-gold-soft tracking-wide mb-4">
              Explore
            </h3>
            <ul className="space-y-2.5 text-sm text-cream/80">
              <li>
                <a href="#destinations" className="hover:text-cream transition-colors">
                  Destinations
                </a>
              </li>
              <li>
                <a href="#experiences" className="hover:text-cream transition-colors">
                  Experiences
                </a>
              </li>
              <li>
                <a href="#trust-pass" className="hover:text-cream transition-colors">
                  India Trust Pass
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="hover:text-cream transition-colors">
                  How It Works
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-cream transition-colors">
                  Frequently Asked Questions
                </a>
              </li>
            </ul>
          </div>

          {/* Contact & Transparency Column */}
          <div className="md:col-span-4">
            <h3 className="text-sm font-semibold text-gold-soft tracking-wide mb-4">
              Concierge Desk
            </h3>
            <ul className="space-y-2.5 text-sm text-cream/80">
              <li>
                Email:{' '}
                <a
                  href="mailto:concierge@indiavisit.example"
                  className="underline decoration-gold/40 underline-offset-4 hover:text-cream transition-colors"
                >
                  concierge@indiavisit.example
                </a>
              </li>
              <li>Base: New Delhi & Jaipur (planning desk setup in progress)</li>
              <li>
                Official e-Visa information:{' '}
                <a
                  href="https://indianvisaonline.gov.in/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-gold/40 underline-offset-4 hover:text-cream transition-colors"
                >
                  indianvisaonline.gov.in
                </a>
              </li>
            </ul>
            <p className="mt-5 text-xs text-cream/60 leading-relaxed">
              India Visit is an independent private platform and is not affiliated with
              or endorsed by any government agency. Contact address above is a
              pre-launch placeholder.
            </p>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-cream/65">
          <p>© {new Date().getFullYear()} India Visit. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span>Phase 1 Frontend Preview</span>
            <span aria-hidden="true">·</span>
            <span>No fabricated reviews or partnerships</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
