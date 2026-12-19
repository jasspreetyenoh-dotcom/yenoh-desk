// Wraps every page inside the app. Unlike the layout, a template starts fresh on each page
// change, so the page's gentle rise-in animation (.page-in in globals.css) plays every time.
export default function Template({ children }) {
  return <div className="page-in">{children}</div>;
}
