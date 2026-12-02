import { createHash, createHmac } from 'node:crypto';
import { escapeXml } from './xml.js';

/**
 * **Test mührü — geçerli imza değildir** (modül 49, Test sağlayıcısı). GİB'in beklediği imza biçimini (XAdES-BES, enveloped,
 * SHA-256; Teknik Kılavuz 2.1.3) şekil olarak taklit eder ki akış ve şema / Schematron denetimleri uçtan uca denenebilsin:
 *
 * - özet (DigestValue) belgenin imzasız halinin gerçek SHA-256'sı, ama **kanonikleştirme (C14N) yapılmaz**;
 * - imza değeri gizli olmayan sabit bir anahtarla HMAC'tir, sertifika "HOTELOS TEST" metnidir.
 *
 * GİB'in onay mührü de (`CounterSignature`, GIB-…-YB / KB dosyası) aynı şekilde taklit edilir. Canlıda imzayı mali mühür /
 * e-imza aracı ya da entegratör atar; bu dosya canlı akışta hiç çağrılmaz.
 */

const NOT_A_KEY = 'HOTELOS-TEST-SEAL-NOT-A-REAL-SIGNATURE';
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';
const FAKE_CERT = Buffer.from('HOTELOS TEST MUHRU - GECERLI BIR SERTIFIKA DEGILDIR').toString('base64');
const FAKE_CERT_DIGEST = createHash('sha256').update(FAKE_CERT).digest('base64');

/** @param {string} text */
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('base64');

/**
 * XAdES-BES şeklinde imza öğesi. @param {{ id: string, digest: string, signingTime: string, subject: string, unsigned?: string }} input
 * @returns {{ xml: string, signatureValue: string }}
 */
function signatureElement({ id, digest, signingTime, subject, unsigned = '' }) {
  const signedProperties =
    `<xades:SignedProperties Id="SignedProperties_${id}"><xades:SignedSignatureProperties><xades:SigningTime>${signingTime}</xades:SigningTime>` +
    `<xades:SigningCertificate><xades:Cert><xades:CertDigest><ds:DigestMethod Algorithm="${SHA256}"/><ds:DigestValue>${FAKE_CERT_DIGEST}</ds:DigestValue></xades:CertDigest>` +
    `<xades:IssuerSerial><ds:X509IssuerName>CN=HotelOS Test Mühür Sağlayıcısı (SİMÜLASYON)</ds:X509IssuerName><ds:X509SerialNumber>1</ds:X509SerialNumber></xades:IssuerSerial>` +
    `</xades:Cert></xades:SigningCertificate></xades:SignedSignatureProperties></xades:SignedProperties>`;
  const signatureValue = createHmac('sha256', NOT_A_KEY).update(`${digest}|${sha256(signedProperties)}`).digest('base64');
  const xml =
    `<ds:Signature Id="Signature_${id}"><ds:SignedInfo Id="SignedInfo_${id}">` +
    `<ds:CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>` +
    `<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>` +
    `<ds:Reference URI=""><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/></ds:Transforms>` +
    `<ds:DigestMethod Algorithm="${SHA256}"/><ds:DigestValue>${digest}</ds:DigestValue></ds:Reference>` +
    `<ds:Reference Id="SignedPropertiesReference_${id}" Type="http://uri.etsi.org/01903#SignedProperties" URI="#SignedProperties_${id}">` +
    `<ds:DigestMethod Algorithm="${SHA256}"/><ds:DigestValue>${sha256(signedProperties)}</ds:DigestValue></ds:Reference></ds:SignedInfo>` +
    `<ds:SignatureValue Id="SignatureValue_${id}">${signatureValue}</ds:SignatureValue>` +
    `<ds:KeyInfo><ds:X509Data><ds:X509SubjectName>${escapeXml(subject)}</ds:X509SubjectName><ds:X509Certificate>${FAKE_CERT}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>` +
    `<ds:Object><xades:QualifyingProperties Target="#Signature_${id}">${signedProperties}${unsigned}</xades:QualifyingProperties></ds:Object></ds:Signature>`;
  return { xml, signatureValue };
}

/**
 * Belgeyi test mührüyle "imzalar": imza kök öğenin son çocuğu olur (enveloped).
 * @param {string} xml imzasız belge @param {'defter' | 'berat' | 'defterraporu'} root
 * @param {{ signingTime: string, subject: string }} options
 * @returns {{ xml: string, signatureValue: string }}
 */
export function testSeal(xml, root, options) {
  const closing = `</edefter:${root}>`;
  if (!xml.endsWith(closing)) throw new Error(`Belge ${closing} ile bitmiyor`);
  const digest = sha256(xml);
  const id = createHash('sha256').update(`${root}|${digest}`).digest('hex').slice(0, 16);
  const signature = signatureElement({ id, digest, signingTime: options.signingTime, subject: options.subject });
  return { xml: `${xml.slice(0, -closing.length)}${signature.xml}${closing}`, signatureValue: signature.signatureValue };
}

/**
 * GİB onayını taklit eder: beratın imzasına GİB karşı imzası (`UnsignedProperties/CounterSignature`) eklenir — GİB
 * örneğindeki (GIB-1234567808-201804-YB-000000.xml) yapı.
 * @param {string} signedBerat @param {{ signingTime: string }} options
 */
export function testGibCounterSeal(signedBerat, options) {
  const marker = '</xades:QualifyingProperties>';
  const at = signedBerat.lastIndexOf(marker);
  if (at < 0) throw new Error('Beratta imza yok');
  const digest = sha256(signedBerat);
  const id = `gib_${createHash('sha256').update(digest).digest('hex').slice(0, 16)}`;
  const counter = signatureElement({ id, digest, signingTime: options.signingTime, subject: 'CN=Gelir İdaresi Başkanlığı (TEST SİMÜLASYONU)' });
  const unsigned = `<xades:UnsignedProperties><xades:UnsignedSignatureProperties><xades:CounterSignature>${counter.xml}</xades:CounterSignature></xades:UnsignedSignatureProperties></xades:UnsignedProperties>`;
  return `${signedBerat.slice(0, at)}${unsigned}${signedBerat.slice(at)}`;
}
