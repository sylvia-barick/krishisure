// proxy.js

// Load environment variables from .env file
// Make sure you have 'dotenv' installed: npm install dotenv
require('dotenv').config();

// Import necessary modules
const express = require('express');
const mongoose = require('mongoose'); // For MongoDB interaction
const cors = require('cors'); // If your React app is on a different port/domain
const NodeCache = require('node-cache'); // For caching AGMARKNET API responses

const app = express();
const PORT = process.env.PORT || 5000; // Use port from .env or default to 5000

// Create a cache instance (cache for 10 minutes)
const cache = new NodeCache({ stdTTL: 600 });

// AGMARKNET API Resource ID
const RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';

// Middleware
app.use(cors()); // Enable CORS for cross-origin requests from your React app
app.use(express.json()); // Enable parsing of JSON request bodies

// --- MongoDB Connection ---
// Get MongoDB URI from .env file.
// Make sure to add MONGODB_URI="your_mongodb_connection_string" to your .env
const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
    console.error('Error: MONGODB_URI is not defined in your .env file.');
    console.error('Please add MONGODB_URI="your_mongodb_connection_string" to your .env');
    process.error('MongoDB URI is missing. Exiting process.'); // Use process.error for critical errors
}

mongoose.connect(MONGODB_URI)
    .then(() => {
        console.log('MongoDB connected successfully!');
    })
    .catch(err => {
        console.error('MongoDB connection error:', err);
        console.error('Failed to connect to MongoDB. Exiting process.'); // Provide more context
        process.error(err); // Use process.error for critical errors
    });

// --- MongoDB Schema and Model for AGMARKNET Records ---
// This schema defines the structure for storing AGMARKNET data in your MongoDB.
const agmarknetRecordSchema = new mongoose.Schema({
    commodity: { type: String, required: true, trim: true },
    market: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    variety: { type: String, trim: true },
    grade: { type: String, trim: true },
    arrival_date: { type: String, required: true, trim: true }, // Storing as string for consistency with API
    min_price: { type: Number },
    max_price: { type: Number },
    modal_price: { type: Number },
    // Add any other fields you might want to store from the AGMARKNET API response
    createdAt: {
        type: Date,
        default: Date.now // Automatically set creation date in your DB
    }
});

// Create a Mongoose Model from the schema.
// 'AgmarknetRecord' will be the name of your collection (pluralized by Mongoose to 'agmarknetrecords').
const AgmarknetRecord = mongoose.model('AgmarknetRecord', agmarknetRecordSchema);

app.get("/", (req, res) => {
  res.send("Backend is running!");
});


// --- Existing AGMARKNET Proxy API Route ---
// This route remains unchanged, it proxies requests to the external AGMARKNET API.
app.get('/api/agmarknet', async (req, res) => {
    const {
        commodity,
        market,
        date, // Corresponds to arrival_date in API
        state,
        district,
        variety,
        grade,
        limit = 10,
        offset = 0,
        dropdown // For specific dropdown data requests
    } = req.query;

    // Use a higher limit for dropdowns
    const isDropdown = dropdown === 'true';
    const MAX_LIMIT = isDropdown ? 2000 : 200;
    const requestedLimit = Number(limit) || 10;
    const actualLimit = Math.min(requestedLimit, MAX_LIMIT);

    const apiKey = process.env.VITE_AGMARKNET_API_KEY;

    if (!apiKey) {
        return res.status(500).json({
            error: 'API key not found. Please set VITE_AGMARKNET_API_KEY in your .env file'
        });
    }

    // Build a cache key based on the request
    const cacheKey = `agmarknet:${JSON.stringify({ commodity, market, date, state, district, variety, grade, actualLimit, offset, isDropdown })}`;

    // Try to serve from cache for dropdown requests
    if (isDropdown) {
        const cached = cache.get(cacheKey);
        if (cached) {
            console.log('Serving dropdown data from cache');
            return res.json(cached);
        }
    }

    let url = `https://api.data.gov.in/resource/${RESOURCE_ID}?api-key=${apiKey}&format=json&limit=${actualLimit}&offset=${offset}`;
    if (commodity) url += `&filters[commodity]=${encodeURIComponent(commodity)}`;
    if (market) url += `&filters[market]=${encodeURIComponent(market)}`;
    if (date) url += `&filters[arrival_date]=${encodeURIComponent(date)}`;
    if (state) url += `&filters[state]=${encodeURIComponent(state)}`;
    if (district) url += `&filters[district]=${encodeURIComponent(district)}`;
    if (variety) url += `&filters[variety]=${encodeURIComponent(variety)}`;
    if (grade) url += `&filters[grade]=${encodeURIComponent(grade)}`;

    console.log('AGMARKNET request:', { requestedLimit, actualLimit, url });

    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = await response.json();
        console.log(`Received ${data.records?.length || 0} records`);

        // Cache dropdown data
        if (isDropdown) {
            cache.set(cacheKey, data);
        }

        res.json(data);
    } catch (e) {
        console.error('Error fetching from AGMARKNET:', e);
        res.status(500).json({
            error: 'Failed to fetch from AGMARKNET',
            details: e.message
        });
    }
});

// proxy.js or server.js
app.post('/api/contact', async (req, res) => {
  const { name, email, message } = req.body;
  try {
    await Contact.create({ name, email, message });
    res.status(201).json({ message: 'Message received!' });
  } catch (error) {
    res.status(500).json({ message: 'Something went wrong' });
  }
});


// --- New MongoDB API Routes for AGMARKNET Records ---
// These routes allow you to save, retrieve, update, and delete AGMARKNET data in your own MongoDB.

// POST a new AGMARKNET record to your database (Create)
app.post('/api/agmarknet-records', async (req, res) => {
    try {
        // Extract relevant fields from the request body.
        // The request body should contain a single AGMARKNET record object.
        const { commodity, market, state, district, variety, grade, arrival_date, min_price, max_price, modal_price } = req.body;

        // Basic validation for required fields
        if (!commodity || !market || !state || !district || !arrival_date) {
            return res.status(400).json({ message: 'Commodity, market, state, district, and arrival_date are required fields.' });
        }

        const newRecord = new AgmarknetRecord({
            commodity,
            market,
            state,
            district,
            variety,
            grade,
            arrival_date,
            min_price,
            max_price,
            modal_price
        });

        await newRecord.save(); // Save the new record to the database
        res.status(201).json(newRecord); // Respond with the created record
    } catch (error) {
        console.error('Error creating AGMARKNET record:', error);
        res.status(500).json({ message: 'Server error creating record', error: error.message });
    }
});

// GET all AGMARKNET records from your database (Read all)
app.get('/api/agmarknet-records', async (req, res) => {
    try {
        // You can add query parameters here for filtering, sorting, pagination if needed
        const records = await AgmarknetRecord.find({}); // Find all documents in the 'agmarknetrecords' collection
        res.status(200).json(records);
    } catch (error) {
        console.error('Error fetching AGMARKNET records:', error);
        res.status(500).json({ message: 'Server error fetching records', error: error.message });
    }
});

// GET a single AGMARKNET record by ID from your database (Read one)
app.get('/api/agmarknet-records/:id', async (req, res) => {
    try {
        const record = await AgmarknetRecord.findById(req.params.id); // Find record by its unique ID
        if (!record) {
            return res.status(404).json({ message: 'AGMARKNET record not found' });
        }
        res.status(200).json(record);
    } catch (error) {
        console.error('Error fetching AGMARKNET record by ID:', error);
        res.status(500).json({ message: 'Server error fetching record', error: error.message });
    }
});

// PUT/PATCH update an AGMARKNET record by ID in your database (Update)
app.put('/api/agmarknet-records/:id', async (req, res) => {
    try {
        const { commodity, market, state, district, variety, grade, arrival_date, min_price, max_price, modal_price } = req.body;

        const updatedRecord = await AgmarknetRecord.findByIdAndUpdate(
            req.params.id,
            { commodity, market, state, district, variety, grade, arrival_date, min_price, max_price, modal_price },
            { new: true, runValidators: true } // Return the updated document and run schema validators
        );

        if (!updatedRecord) {
            return res.status(404).json({ message: 'AGMARKNET record not found' });
        }
        res.status(200).json(updatedRecord);
    } catch (error) {
        console.error('Error updating AGMARKNET record:', error);
        res.status(500).json({ message: 'Server error updating record', error: error.message });
    }
});

// DELETE an AGMARKNET record by ID from your database (Delete)
app.delete('/api/agmarknet-records/:id', async (req, res) => {
    try {
        const deletedRecord = await AgmarknetRecord.findByIdAndDelete(req.params.id);
        if (!deletedRecord) {
            return res.status(404).json({ message: 'AGMARKNET record not found' });
        }
        res.status(200).json({ message: 'AGMARKNET record deleted successfully', deletedRecord });
    } catch (error) {
        console.error('Error deleting AGMARKNET record:', error);
        res.status(500).json({ message: 'Server error deleting record', error: error.message });
    }
});


// Start the server
app.listen(PORT, () => {
    console.log(`Proxy server running on port ${PORT}`);
});
