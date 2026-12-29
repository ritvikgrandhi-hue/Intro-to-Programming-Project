// Turn the contact form into a pre-filled email draft for the customer to review.
const form = document.querySelector("#contact-form");

form.addEventListener("submit", function (event) {
  event.preventDefault();
  const formData = new FormData(form);
  const subject = encodeURIComponent(formData.get("subject"));
  const message = [
    `Name: ${formData.get("name")}`,
    `Email: ${formData.get("email")}`,
    "",
    "Message:",
    formData.get("message")
  ].join("\n");
  const body = encodeURIComponent(message);

  window.location.href = `mailto:ritvikgrandhi956@gmail.com?subject=${subject}&body=${body}`;
});
